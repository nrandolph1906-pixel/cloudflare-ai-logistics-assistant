import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { MODEL } from "../src/analyze.js";

const url = "https://example.test/api/analyze";

const assessment = {
  classification: "Shipment delay",
  priority: "HIGH",
  confirmed_facts: ["40 switches delayed"],
  unknowns: ["Confirmed revised ETA"],
  assumptions: [],
  operational_impact: "The delayed shipment may disrupt tomorrow's scheduled installation.",
  immediate_actions: ["Contact carrier", "Notify installation team"],
  escalation: "Notify the project owner immediately because the installation deadline is threatened.",
  stakeholder_update: "The equipment shipment is delayed. The revised ETA remains unconfirmed. Please review potential installation impacts and mitigation options."
};

function request(input = { scenarioId: "SYN-001" }) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
}

function mockAI(response = assessment) {
  return {
    AI: {
      async run(model, options) {
        assert.equal(model, MODEL);
        assert.equal(options.temperature, 0.2);
        assert.equal(options.max_tokens, 2048);
        assert.equal(options.stream, false);
        assert.equal(options.response_format.type, "json_schema");
        return { response };
      }
    }
  };
}

test("Valid structured AI assessment", async () => {
  const res = await worker.fetch(request(), mockAI());
  assert.equal(res.status, 200);

  const data = await res.json();
  assert.equal(data.assessment.priority, "HIGH");
  assert.equal(data.human_review_required, true);
  assert.equal(data.synthetic, true);
});

test("Accepts JSON string model output", async () => {
  const res = await worker.fetch(
    request(),
    mockAI(JSON.stringify(assessment))
  );
  assert.equal(res.status, 200);
});

test("Rejects unsupported synthetic scenario", async () => {
  const res = await worker.fetch(
    request({ scenarioId: "UNKNOWN" }),
    mockAI()
  );
  assert.equal(res.status, 400);
});

test("Rejects malformed JSON", async () => {
  const res = await worker.fetch(new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{"
  }), mockAI());
  assert.equal(res.status, 400);
});

test("Rejects incorrect content type", async () => {
  const res = await worker.fetch(new Request(url, {
    method: "POST",
    body: "invalid"
  }), mockAI());
  assert.equal(res.status, 415);
});

test("Handles missing AI binding", async () => {
  const res = await worker.fetch(request(), {});
  assert.equal(res.status, 503);
});

test("Rejects invalid model priority", async () => {
  const res = await worker.fetch(request(), mockAI({
    ...assessment,
    priority: "UNKNOWN"
  }));
  assert.equal(res.status, 502);
});

test("Handles inference failure", async () => {
  const res = await worker.fetch(request(), {
    AI: {
      async run() {
        throw new Error("Simulated service failure");
      }
    }
  });
  assert.equal(res.status, 502);
});


for (const [field, placeholder] of [
  ["operational_impact", "CRITICAL"],
  ["escalation", "REQUIRED"],
  ["stakeholder_update", "RECOMMENDED"]
]) {
  test(`Rejects placeholder in ${field}`, async () => {
    const res = await worker.fetch(
      request(),
      mockAI({ ...assessment, [field]: placeholder })
    );
    assert.equal(res.status, 502);
  });
}

test("Rejects empty unknowns", async () => {
  const res = await worker.fetch(
    request(),
    mockAI({ ...assessment, unknowns: [] })
  );
  assert.equal(res.status, 502);
});

test("Rejects insufficient immediate actions", async () => {
  const res = await worker.fetch(
    request(),
    mockAI({ ...assessment, immediate_actions: ["Review"] })
  );
  assert.equal(res.status, 502);
});
