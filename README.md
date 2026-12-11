# cf_ai_network_troubleshooting_copilot

An AI copilot for network incidents, built entirely on Cloudflare. Paste logs, configs or `curl` / `dig` / `openssl` output. A Cloudflare Workflow then **classifies** the issue (TLS, DNS, HTTP, load balancer, CDN, WAF, connectivity, BGP, performance), **extracts the key facts** and **suggests ranked fixes with reasoning**. Each incident is its own Durable Object, so its chat history and findings are saved and you can come back to it later.

**Live demo:** https://cf-ai-network-troubleshooting-copilot.vishaljohnvarghese-mec.workers.dev (open it, click a sample, press **Diagnose**)

| Requirement | Implementation |
| --- | --- |
| LLM | Workers AI, `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (streamed chat + JSON mode for workflow steps) |
| Workflow / coordination | Cloudflare Workflows (`DiagnosisWorkflow`, built on `AgentWorkflow` from the Agents SDK) |
| User input | React chat UI served as static assets by the same Worker, over a WebSocket |
| Memory / state | Durable Objects via the Agents SDK: `IncidentAgent` (`AIChatAgent`) stores chat + findings in SQLite |

## Architecture

```
Browser (React)  ──WebSocket /agents/incident-agent/<id>──►  IncidentAgent (Durable Object, one per incident)
   │                                                          • chat history (AIChatAgent, SQLite)
   │                                                          • findings table (SQLite)
   │                                                          • live state → synced to the UI
   │                                                          • tool run_diagnosis / "Diagnose" button
   │                                                                 │ runWorkflow()
   │                                                                 ▼
   │                                                   DiagnosisWorkflow (Cloudflare Workflows)
   │                                                     1. classify   (Llama 3.3, JSON mode)
   │                                                     2. extract    (Llama 3.3, JSON mode)
   │                                                     3. rank fixes (Llama 3.3, JSON mode)
   │                                                     reportProgress → live step indicator
   │                                                     step.reportComplete → onWorkflowComplete
   └──WebSocket /agents/incident-index/<workspace>──►  IncidentIndex (sidebar list of incidents)
```

- Each workflow step is a durable `step.do` with 3 retries. If a later step fails, earlier LLM results are not recomputed.
- Model output is validated with zod (`src/workflow/schemas.ts`). Invalid output throws, so Workflows retries the step.
- Follow-up chat questions are answered with the latest findings included in the system prompt.
- The incident ID is in the URL (`?incident=<id>`), so you can bookmark it. The sidebar is scoped to a random per-browser workspace ID. Use "copy link" to open it on another device.

## Project layout

```
src/server.ts                       Worker entry: routeAgentRequest + class exports
src/agent/incident-agent.ts         AIChatAgent: chat, tool, findings storage, workflow callbacks
src/agent/incident-index.ts         Sidebar index agent
src/agent/prompts.ts                System prompts (chat + each diagnosis step)
src/agent/dedupe-ai-binding.ts      Fix for duplicated streamed tokens (see Notes)
src/workflow/diagnosis-workflow.ts  classify → extract → rank workflow
src/workflow/schemas.ts             JSON schemas + validators for LLM output
src/shared/                         Types and markdown formatting shared by server and client
src/client/                         React UI (sidebar, chat, workflow progress, findings panel)
samples/                            Example incidents (expired TLS cert, DNSSEC SERVFAIL, LB 502s)
test/                               Vitest unit tests (LLM output validation, SSE dedupe)
```

## Run locally

Prerequisites: Node.js 20.19+ (22 LTS recommended) and a Cloudflare account. Workers AI runs remotely even in local dev, so it uses your account and can incur usage charges.

```bash
npm install
npx wrangler login        # once; needed for Workers AI in local dev
npm run dev               # http://localhost:5173
```

Open the app, click a sample (e.g. "Expired TLS cert"), and press **Diagnose**. You'll see the three workflow steps progress, then a summary in the chat and full details in the Findings panel. Ask follow-ups such as "what command should I run first for fix 2?".

## Deploy

```bash
npx wrangler login
npm run deploy            # vite build && wrangler deploy
```

This creates the Worker, both Durable Object classes (SQLite-backed, migration `v1`) and the `cf-ai-ntc-diagnosis` Workflow. The command prints the `*.workers.dev` URL.

Other scripts: `npm test` (unit tests), `npm run typecheck`, `npm run types` (regenerates `env.d.ts` after you change `wrangler.jsonc`).

## Notes and limits

- There is no authentication. Incident and workspace IDs are random UUIDs, which act as bearer links. Add Cloudflare Access before using real production data.
- Input is truncated to about 24k characters (keeping the head and tail) to fit Llama 3.3's 24k-token context.
- Workers AI JSON mode doesn't guarantee the output matches the schema. Without `minItems`, Llama 3.3 often returned empty `facts`/`fixes` arrays. The schemas now require items, and zod validation plus step retries handle the rest.
- When streaming Llama 3.3, Workers AI sends each event in both its native format (`response`) and the OpenAI format (`choices[].delta`). `workers-ai-provider` 4.0.1 reads both, which doubles every token and garbles tool-call arguments. `dedupeStreamingBinding()` wraps the AI binding and strips the duplicate fields.
- Llama 3.3 calls any tool it's offered, even for simple questions. So `run_diagnosis` is only enabled when the latest message is long enough to be pasted evidence, and it takes no arguments (it diagnoses the latest message).
- See [PROMPTS.md](PROMPTS.md) for the AI prompts used to build this project.
