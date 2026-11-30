
export default {
  async fetch(request) {
    const url = new URL(request.url);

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
        developmentStage: "bootstrap",
        capabilities: {
          workersAI: "pending",
          persistentStorage: "pending",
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
