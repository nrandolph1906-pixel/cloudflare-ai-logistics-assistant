import { handleCases } from "./cases.js";
import { analyze } from "./analyze.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (["/app.html", "/app.css", "/app.js"]
        .includes(url.pathname)) {
      if (request.method !== "GET") {
        return Response.json(
          { error: "Method not allowed" },
          { status: 405 }
        );
      }

      if (!env?.ASSETS) {
        return Response.json(
          { error: "Interface binding unavailable" },
          { status: 503 }
        );
      }

      const asset = await env.ASSETS.fetch(request);
      const headers = new Headers(asset.headers);

      headers.set("Cache-Control", "no-store");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("Referrer-Policy", "no-referrer");

      headers.set("Content-Security-Policy",
        "default-src 'none'; script-src 'self'; " +
        "style-src 'self'; connect-src 'self'; " +
        "base-uri 'none'; frame-ancestors 'none'; " +
        "form-action 'none'"
      );

      return new Response(asset.body, {
        status: asset.status,
        headers
      });
    }


    if (url.pathname === "/api/cases" ||
        url.pathname.startsWith("/api/cases/")) {
      return handleCases(request, env);
    }

    if (url.pathname === "/api/analyze") {
      return analyze(request, env);
    }

    if (
      request.method === "GET" &&
      (url.pathname === "/" ||
       url.pathname === "/api/health")
    ) {
      return Response.json({
        application: "AI Logistics Exception Management Assistant",
        version: "0.1.0",
        environment: "development",
        worker: "reachable",
        developmentStage: "ai-integration",
        capabilities: {
          workersAI: env?.AI ? "binding-present" : "pending",
          persistentStorage: env?.DB ? "binding-present" : "pending",
          chatInterface: env?.ASSETS ? "binding-present" : "pending"
        }
      });
    }

    return Response.json(
      { error: "Endpoint not found" },
      { status: 404 }
    );
  }
};
