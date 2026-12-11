// Worker entry point.
//
// - /agents/:agent/:name  → Agents SDK (WebSocket + HTTP) for IncidentAgent / IncidentIndex
// - /api/health           → simple health check
// - everything else       → the React UI (static assets built by Vite)

import { routeAgentRequest } from "agents";

export { IncidentAgent } from "./agent/incident-agent";
export { IncidentIndex } from "./agent/incident-index";
export { DiagnosisWorkflow } from "./workflow/diagnosis-workflow";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({ ok: true });
    }

    return (
      (await routeAgentRequest(request, env)) ??
      new Response("Not found", { status: 404 })
    );
  }
} satisfies ExportedHandler<Env>;
