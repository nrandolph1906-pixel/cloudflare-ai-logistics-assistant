import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const url = "https://example.test/app.html";

test("Serves interface using static asset binding", async () => {
  const res = await worker.fetch(new Request(url), {
    ASSETS: {
      async fetch(request) {
        assert.equal(request.url, url);
        return new Response("<h1>Assistant</h1>", {
          headers: { "Content-Type": "text/html" }
        });
      }
    }
  });

  assert.equal(res.status, 200);
  assert.match(await res.text(), /Assistant/);
});

test("Interface response includes security headers", async () => {
  const res = await worker.fetch(new Request(url), {
    ASSETS: {
      async fetch() {
        return new Response("Interface");
      }
    }
  });

  assert.match(
    res.headers.get("Content-Security-Policy"),
    /frame-ancestors 'none'/
  );

  assert.equal(
    res.headers.get("X-Content-Type-Options"),
    "nosniff"
  );
  assert.equal(res.headers.get("Cache-Control"), "no-store");
});

test("Missing interface binding returns 503", async () => {
  const res = await worker.fetch(new Request(url), {});
  assert.equal(res.status, 503);
});

test("Interface rejects unsupported method", async () => {
  const res = await worker.fetch(
    new Request(url, { method: "POST" }), {}
  );
  assert.equal(res.status, 405);
});
