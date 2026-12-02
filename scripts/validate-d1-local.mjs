import assert from "node:assert/strict";
import { getPlatformProxy } from "wrangler";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import worker from "../src/index.js";

const [phase, persistRoot, evidence] = process.argv.slice(2);

assert.ok(["create", "restore"].includes(phase));
assert.ok(persistRoot && evidence);

const config = JSON.parse(
  readFileSync("wrangler.local.jsonc", "utf8")
    .replace(/^\s*\/\/.*$/gm, "")
);

assert.equal(config.ai, undefined);
assert.equal(config.workers_dev, false);
assert.equal(config.preview_urls, false);
assert.equal(config.d1_databases.length, 1);
assert.equal(config.d1_databases[0].remote, false);
assert.equal(
  config.d1_databases[0].database_id,
  "00000000-0000-4000-8000-000000000001"
);

const assessment = {
  classification: "Shipment delay",
  priority: "HIGH",
  confirmed_facts: ["40 network switches delayed"],
  unknowns: ["Revised carrier ETA"],
  assumptions: [],
  operational_impact:
    "The delayed shipment may disrupt tomorrow's scheduled installation.",
  immediate_actions: [
    "Obtain a confirmed carrier ETA",
    "Notify the installation team"
  ],
  escalation:
    "Notify the project manager immediately because the installation deadline is threatened.",
  stakeholder_update:
    "The shipment is delayed and the revised delivery time remains unknown. Please review installation risks and mitigation options."
};

const platform = await getPlatformProxy({
  configPath: resolve("wrangler.local.jsonc"),
  persist: {
    path: resolve(persistRoot, "v3")
  },
  remoteBindings: false
});

let mockCalls = 0;

const env = {
  DB: platform.env.DB,
  AI: {
    async run() {
      mockCalls++;
      assert.equal(phase, "create");
      return { response: assessment };
    }
  }
};

async function call(method, path = "", body) {
  const response = await worker.fetch(
    new Request("https://example.test/api/cases" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined
        ? undefined : JSON.stringify(body)
    }),
    env
  );

  return {
    status: response.status,
    data: await response.json()
  };
}

function save(filename, value) {
  writeFileSync(
    join(evidence, filename),
    JSON.stringify(value, null, 2) + "\n",
    "utf8"
  );
}

try {
  if (phase === "create") {
    const initial = await call("GET");

    assert.equal(initial.status, 200);
    assert.equal(initial.data.cases.length, 0);

    const created = await call("POST", "", {
      scenarioId: "SYN-001"
    });

    assert.equal(created.status, 201);

    const id = created.data.case_id;

    const updates = await Promise.all([
      call("PATCH", "/" + id, {
        status: "INVESTIGATING",
        revision: 1
      }),
      call("PATCH", "/" + id, {
        status: "INVESTIGATING",
        revision: 1
      })
    ]);

    assert.deepEqual(
      updates.map(r => r.status).sort(),
      [200, 409]
    );

    const saved = await call("GET", "/" + id);

    assert.equal(saved.status, 200);
    assert.equal(saved.data.case.revision, 2);
    assert.equal(saved.data.case.status, "INVESTIGATING");
    assert.equal(saved.data.events.length, 2);
    assert.deepEqual(saved.data.case.assessment, assessment);
    assert.equal(mockCalls, 1);

    save("SESSION_1.json", {
      status: "PASS",
      mode: "LOCAL_D1_MOCK_AI",
      pid: process.pid,
      case_id: id,
      conflict_statuses: updates.map(r => r.status),
      record: saved.data
    });

    console.log("SESSION 1: PASS");
    console.log("Case created:", id);
    console.log("Concurrent update protection: PASS");
  }

  if (phase === "restore") {
    const previous = JSON.parse(
      readFileSync(join(evidence, "SESSION_1.json"), "utf8")
    );

    const id = previous.case_id;
    const restored = await call("GET", "/" + id);

    assert.equal(restored.status, 200);
    assert.deepEqual(restored.data, previous.record);

    const list = await call("GET");

    assert.equal(list.status, 200);
    assert.equal(list.data.cases.length, 1);
    assert.equal(list.data.cases[0].case_id, id);

    const updated = await call("PATCH", "/" + id, {
      status: "RESOLVED",
      revision: 2
    });

    assert.equal(updated.status, 200);

    const final = await call("GET", "/" + id);

    assert.equal(final.status, 200);
    assert.equal(final.data.case.status, "RESOLVED");
    assert.equal(final.data.case.revision, 3);

    assert.deepEqual(
      final.data.events.map(e => e.new_status),
      ["OPEN", "INVESTIGATING", "RESOLVED"]
    );

    assert.deepEqual(final.data.case.assessment, assessment);
    assert.equal(mockCalls, 0);

    save("SESSION_2.json", {
      status: "PASS",
      mode: "LOCAL_D1_MOCK_AI",
      pid: process.pid,
      case_id: id,
      record: final.data
    });

    console.log("SESSION 2: PASS");
    console.log("Persistence across processes: PASS");
    console.log("Complete case history: PASS");
  }
} finally {
  await platform.dispose();
}
