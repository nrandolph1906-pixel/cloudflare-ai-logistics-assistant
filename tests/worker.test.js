
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const baseURL = "https://example.test";

test("Root endpoint returns application information", async () => {
  const response = await worker.fetch(
    new Request(`${baseURL}/`)
  );

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(
    data.application,
    "AI Logistics Exception Management Assistant"
  );

  assert.equal(data.version, "0.1.0");
});

test("Health endpoint returns reachable status", async () => {
  const response = await worker.fetch(
    new Request(`${baseURL}/api/health`)
  );

  assert.equal(response.status, 200);

  const data = await response.json();

  assert.equal(data.worker, "reachable");
});

test("Unknown endpoint returns 404", async () => {
  const response = await worker.fetch(
    new Request(`${baseURL}/unknown`)
  );

  assert.equal(response.status, 404);
});

test("Unsupported request returns 404", async () => {
  const response = await worker.fetch(
    new Request(`${baseURL}/api/health`, {
      method: "POST"
    })
  );

  assert.equal(response.status, 404);
});
