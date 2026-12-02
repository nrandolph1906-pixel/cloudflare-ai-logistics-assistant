import { handleCases } from "./cases.js";
import { analyze } from "./analyze.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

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
          chatInterface: "pending"
        }
      });
    }

    return Response.json(
      { error: "Endpoint not found" },
      { status: 404 }
    );
  }
};
