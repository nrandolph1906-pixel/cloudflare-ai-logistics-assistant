import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";

const assessment = {
  classification: "Shipment delay",
  priority: "HIGH",
  confirmed_facts: ["40 network switches delayed"],
  unknowns: ["Revised carrier ETA"],
  assumptions: [],
  operational_impact:
    "The delay may disrupt tomorrow's scheduled installation.",
  immediate_actions: [
    "Obtain a confirmed carrier ETA",
    "Notify the installation team"
  ],
  escalation:
    "Notify the project manager immediately because the installation deadline is threatened.",
  stakeholder_update:
    "The shipment is delayed and the revised delivery time remains unknown. Please review installation risks and mitigation options."
};

function fixture(t) {
  const sql = new DatabaseSync(":memory:");

  sql.exec(readFileSync(
    new URL("../migrations/0001_initial.sql", import.meta.url),
    "utf8"
  ));

  t.after(() => sql.close());

  function prepare(query, params = []) {
    return {
      bind: (...args) => prepare(query, args),

      first: () =>
        sql.prepare(query).get(...params) ?? null,

      all: () => ({
        results: sql.prepare(query).all(...params)
      }),

      run: () => ({
        success: true,
        meta: {
          changes: Number(
            sql.prepare(query).run(...params).changes
          )
        }
      })
    };
  }

  const env = {
    AI: {
      async run() {
        return { response: assessment };
      }
    },

    DB: {
      prepare,

      async batch(statements) {
        sql.exec("BEGIN");
        try {
          const results = statements.map(s => s.run());
          sql.exec("COMMIT");
          return results;
        } catch (error) {
          sql.exec("ROLLBACK");
          throw error;
        }
      }
    }
  };

  return { env, sql };
}

function call(env, method, path = "", body) {
  return worker.fetch(new Request(
    "https://example.test/api/cases" + path,
    {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined
        ? undefined : JSON.stringify(body)
    }
  ), env);
}

async function create(env) {
  const res = await call(env, "POST", "", {
    scenarioId: "SYN-001"
  });

  assert.equal(res.status, 201);
  return res.json();
}

test("Missing database returns 503", async () => {
  assert.equal((await call({}, "GET")).status, 503);
});

test("Creates and retrieves a case with history", async t => {
  const { env } = fixture(t);
  const saved = await create(env);

  const res = await call(env, "GET", "/" + saved.case_id);
  const data = await res.json();

  assert.equal(res.status, 200);
  assert.equal(data.case.priority, "HIGH");
  assert.equal(data.case.status, "OPEN");
  assert.equal(data.case.revision, 1);
  assert.deepEqual(data.case.assessment, assessment);
  assert.equal(data.events.length, 1);
  assert.equal(data.events[0].event_type, "CREATED");

  const list = await (await call(env, "GET")).json();
  assert.equal(list.cases.length, 1);
  assert.equal(list.cases[0].case_id, saved.case_id);
});

test("Rejects unsupported scenarios before inference", async t => {
  const { env, sql } = fixture(t);

  env.AI.run = () => {
    assert.fail("AI should not be invoked");
  };

  const res = await call(env, "POST", "", {
    scenarioId: "INVALID"
  });

  assert.equal(res.status, 400);
  assert.equal(sql.prepare(
    "SELECT COUNT(*) AS n FROM cases"
  ).get().n, 0);
});

test("Failed AI assessment creates no case", async t => {
  const { env, sql } = fixture(t);

  env.AI.run = async () => ({
    response: { priority: "INVALID" }
  });

  assert.equal((await call(env, "POST", "", {
    scenarioId: "SYN-001"
  })).status, 502);

  assert.equal(sql.prepare(
    "SELECT COUNT(*) AS n FROM cases"
  ).get().n, 0);
});

test("Records complete case lifecycle", async t => {
  const { env } = fixture(t);
  const saved = await create(env);
  const path = "/" + saved.case_id;

  assert.equal((await call(env, "PATCH", path, {
    status: "INVESTIGATING", revision: 1
  })).status, 200);

  assert.equal((await call(env, "PATCH", path, {
    status: "RESOLVED", revision: 2
  })).status, 200);

  const data = await (await call(env, "GET", path)).json();

  assert.equal(data.case.status, "RESOLVED");
  assert.equal(data.case.revision, 3);
  assert.deepEqual(
    data.events.map(e => e.new_status),
    ["OPEN", "INVESTIGATING", "RESOLVED"]
  );
});

test("Rejects stale revisions without extra events", async t => {
  const { env } = fixture(t);
  const saved = await create(env);
  const path = "/" + saved.case_id;

  const updates = await Promise.all([
    call(env, "PATCH", path, {
      status: "INVESTIGATING", revision: 1
    }),
    call(env, "PATCH", path, {
      status: "INVESTIGATING", revision: 1
    })
  ]);

  assert.deepEqual(
    updates.map(r => r.status).sort(),
    [200, 409]
  );

  const data = await (await call(env, "GET", path)).json();

  assert.equal(data.case.revision, 2);
  assert.equal(data.events.length, 2);
});

test("Rejects invalid lifecycle transition", async t => {
  const { env } = fixture(t);
  const saved = await create(env);
  const path = "/" + saved.case_id;

  const res = await call(env, "PATCH", path, {
    status: "RESOLVED", revision: 1
  });

  assert.equal(res.status, 409);

  const data = await (await call(env, "GET", path)).json();

  assert.equal(data.case.status, "OPEN");
  assert.equal(data.events.length, 1);
});

test("Missing case returns 404", async t => {
  const { env } = fixture(t);
  const path = "/" + crypto.randomUUID();

  assert.equal((await call(env, "GET", path)).status, 404);
});

test("Case creation rolls back if history fails", async t => {
  const { env, sql } = fixture(t);

  sql.exec(`
    CREATE TRIGGER fail_event
    BEFORE INSERT ON case_events
    BEGIN
      SELECT RAISE(ABORT, 'Simulated history failure');
    END;
  `);

  const res = await call(env, "POST", "", {
    scenarioId: "SYN-001"
  });

  assert.equal(res.status, 500);

  assert.equal(sql.prepare(
    "SELECT COUNT(*) AS n FROM cases"
  ).get().n, 0);
});

test("Status history rolls back if update fails", async t => {
  const { env, sql } = fixture(t);
  const saved = await create(env);

  sql.exec(`
    CREATE TRIGGER fail_update
    BEFORE UPDATE ON cases
    BEGIN
      SELECT RAISE(ABORT, 'Simulated update failure');
    END;
  `);

  const path = "/" + saved.case_id;

  const res = await call(env, "PATCH", path, {
    status: "INVESTIGATING", revision: 1
  });

  assert.equal(res.status, 500);

  const data = await (await call(env, "GET", path)).json();

  assert.equal(data.case.status, "OPEN");
  assert.equal(data.events.length, 1);
});
