// IncidentAgent: one Durable Object per incident, built on the Agents SDK.
//
// - Chat history is persisted by AIChatAgent (SQLite inside the Durable Object).
// - Every diagnosis result is stored in a `findings` SQL table.
// - Live state (title, category, workflow progress, latest findings) is synced
//   to every connected browser through the Agents state protocol.
// - Diagnoses run in DiagnosisWorkflow (Cloudflare Workflows); results come back
//   through onWorkflowProgress / onWorkflowComplete / onWorkflowError.

import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import { callable, getAgentByName, type Connection } from "agents";
import {
  convertToModelMessages,
  isStepCount,
  pruneMessages,
  streamText,
  tool,
  type UIMessage
} from "ai";
import { createWorkersAI } from "workers-ai-provider";
import { z } from "zod";
import { findingsToMarkdown } from "../shared/format";
import type {
  DiagnosisParams,
  DiagnosisProgress,
  DiagnosisRun,
  Findings,
  IncidentState,
  IncidentSummary
} from "../shared/types";
import { MODEL } from "../workflow/diagnosis-workflow";
import { dedupeStreamingBinding } from "./dedupe-ai-binding";
import { chatSystemPrompt } from "./prompts";

export const DEFAULT_TITLE = "New incident";
const MIN_EVIDENCE_CHARS = 20;
/** The chat tool only diagnoses messages that look like pasted evidence, not short questions. */
const MIN_TOOL_EVIDENCE_CHARS = 150;

type StartResult = { started: true; workflowId: string } | { started: false; reason: string };

export class IncidentAgent extends AIChatAgent<Env, IncidentState> {
  maxPersistedMessages = 500;

  initialState: IncidentState = {
    title: DEFAULT_TITLE,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    category: null,
    diagnosis: null,
    latestFindings: null
  };

  onStart() {
    this.sql`CREATE TABLE IF NOT EXISTS findings (
      id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      data TEXT NOT NULL
    )`;
    this.sql`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
  }

  /** Clients may read state but only the server may change it. */
  validateStateChange(_next: IncidentState, source: Connection | "server"): void {
    if (source !== "server") throw new Error("State is read-only for clients");
  }

  // -------------------------------------------------------------------------
  // Methods callable from the browser (agent.stub.<name>(...))

  /** Links this incident to the browser workspace whose sidebar lists it. */
  @callable()
  async attachWorkspace(workspaceId: string): Promise<void> {
    if (!/^[\w-]{8,64}$/.test(workspaceId)) throw new Error("Invalid workspace id");
    this.sql`INSERT INTO meta (key, value) VALUES ('workspace', ${workspaceId})
             ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
    if (this.messages.length > 0 || this.state.diagnosis) await this.syncIndex();
  }

  /** "Diagnose" button: posts the evidence to the chat and starts the workflow. */
  @callable()
  async startDiagnosis(evidence: string): Promise<StartResult> {
    const text = evidence.trim();
    if (text.length < MIN_EVIDENCE_CHARS) {
      return { started: false, reason: "Paste more evidence (logs, config, curl output) first." };
    }
    if (this.isDiagnosing()) {
      return { started: false, reason: "A diagnosis is already running for this incident." };
    }
    this.maybeSetTitleFrom(text);
    await this.appendMessage("user", `Diagnose this:\n\n\`\`\`\n${text}\n\`\`\``);
    return this.beginDiagnosis({ input: text });
  }

  /** All diagnoses run for this incident, newest first. */
  @callable()
  async listFindings(): Promise<Findings[]> {
    const rows = this.sql<{ data: string }>`SELECT data FROM findings ORDER BY created_at DESC`;
    return rows.map((r) => JSON.parse(r.data) as Findings);
  }

  // -------------------------------------------------------------------------
  // Chat

  async onChatMessage(_onFinish: unknown, options?: OnChatMessageOptions) {
    const lastUserText = latestUserText(this.messages);
    if (lastUserText) this.maybeSetTitleFrom(lastUserText);
    this.touch();
    await this.syncIndex();

    const workersai = createWorkersAI({ binding: dedupeStreamingBinding(this.env.AI) });

    const result = streamText({
      model: workersai(MODEL, { sessionAffinity: this.sessionAffinity }),
      system: chatSystemPrompt({
        title: this.state.title,
        findings: this.state.latestFindings,
        diagnosisRunning: this.isDiagnosing()
      }),
      messages: pruneMessages({
        messages: await convertToModelMessages(this.messages),
        toolCalls: "before-last-2-messages"
      }),
      tools: {
        run_diagnosis: tool({
          description:
            "Start the multi-step diagnosis (classify issue → extract facts → rank fixes) on the " +
            "evidence in the user's latest message. Use when the user pastes logs, configs, " +
            "curl/dig/openssl output or error messages.",
          // No arguments on purpose: the evidence is the user's latest message, and
          // Llama's streamed tool arguments are sometimes garbled (see repairToolCall).
          inputSchema: z.object({}),
          execute: async () => {
            const evidence = latestUserText(this.messages);
            if (evidence.length < MIN_TOOL_EVIDENCE_CHARS) {
              return {
                started: false,
                reason:
                  "The latest message is a question, not pasted logs or output. Do not call run_diagnosis; answer it directly."
              };
            }
            const res = await this.beginDiagnosis({ input: evidence });
            return res.started
              ? { ...res, note: "Diagnosis running. Results will be posted in the chat when it finishes (about 20-60 seconds)." }
              : res;
          }
        })
      },
      // run_diagnosis takes no input, so a malformed argument string is safe to replace.
      repairToolCall: async ({ toolCall }) =>
        toolCall.toolName === "run_diagnosis" ? { ...toolCall, input: "{}" } : null,
      // Llama 3.3 calls any tool it is offered, so only offer run_diagnosis when the
      // latest message is long enough to be pasted evidence rather than a question.
      activeTools:
        lastUserText.length >= MIN_TOOL_EVIDENCE_CHARS && !this.isDiagnosing()
          ? ["run_diagnosis"]
          : [],
      stopWhen: isStepCount(3),
      abortSignal: options?.abortSignal,
      temperature: 0.3
    });

    return result.toUIMessageStreamResponse();
  }

  // -------------------------------------------------------------------------
  // Workflow callbacks (called by DiagnosisWorkflow via AgentWorkflow)

  async onWorkflowProgress(_name: string, workflowId: string, progress: unknown) {
    const run = this.state.diagnosis;
    if (!run || run.workflowId !== workflowId || run.status !== "running") return;
    const p = progress as DiagnosisProgress;

    const next: Partial<IncidentState> = {
      diagnosis: {
        ...run,
        steps: { ...run.steps, [p.step]: p.status },
        message: p.message
      }
    };
    // Classification lands early: show the title and category right away.
    if (p.step === "classify" && p.status === "complete") {
      if (typeof p.title === "string" && p.title) next.title = p.title;
      if (typeof p.category === "string") next.category = p.category as IncidentState["category"];
    }
    this.setState({ ...this.state, ...next, updatedAt: Date.now() });
    if (next.title) await this.syncIndex();
  }

  async onWorkflowComplete(_name: string, workflowId: string, result?: unknown) {
    const findings = result as Findings | undefined;
    if (!findings?.classification) return;

    // Idempotent: reportComplete may be delivered more than once.
    const existing = this.sql`SELECT id FROM findings WHERE workflow_id = ${workflowId}`;
    if (existing.length > 0) return;

    this.sql`INSERT INTO findings (id, workflow_id, created_at, category, title, data)
             VALUES (${findings.id}, ${workflowId}, ${findings.createdAt},
                     ${findings.classification.category}, ${findings.classification.title},
                     ${JSON.stringify(findings)})`;

    const run = this.state.diagnosis;
    this.setState({
      ...this.state,
      title: findings.classification.title,
      category: findings.classification.category,
      latestFindings: findings,
      updatedAt: Date.now(),
      diagnosis:
        run && run.workflowId === workflowId
          ? {
              ...run,
              status: "complete",
              steps: { classify: "complete", extract: "complete", rank: "complete" },
              message: "Diagnosis complete"
            }
          : run
    });

    await this.appendMessage("assistant", findingsToMarkdown(findings));
    await this.syncIndex();
  }

  async onWorkflowError(_name: string, workflowId: string, error: string) {
    const run = this.state.diagnosis;
    if (!run || run.workflowId !== workflowId || run.status !== "running") return;

    const steps = { ...run.steps };
    for (const k of Object.keys(steps) as (keyof typeof steps)[]) {
      if (steps[k] === "running") steps[k] = "error";
    }
    this.setState({
      ...this.state,
      updatedAt: Date.now(),
      diagnosis: { ...run, status: "error", steps, error }
    });
    await this.appendMessage(
      "assistant",
      `⚠️ The diagnosis failed: ${error}\n\nYou can retry with the Diagnose button, or ask me about the evidence directly.`
    );
    await this.syncIndex();
  }

  // -------------------------------------------------------------------------
  // Internals

  private isDiagnosing(): boolean {
    const run = this.state.diagnosis;
    // Treat runs older than 15 minutes as dead so a lost callback can't block new runs.
    return !!run && run.status === "running" && Date.now() - run.startedAt < 15 * 60_000;
  }

  private async beginDiagnosis(params: DiagnosisParams): Promise<StartResult> {
    if (this.isDiagnosing()) {
      return { started: false, reason: "A diagnosis is already running for this incident." };
    }
    if (params.input.trim().length < MIN_EVIDENCE_CHARS) {
      return { started: false, reason: "Not enough evidence to diagnose." };
    }

    // Choose the instance id up front and record it before the workflow can
    // report progress, so early callbacks always match this run.
    const workflowId = crypto.randomUUID();
    const previous = this.state.diagnosis;
    const run: DiagnosisRun = {
      workflowId,
      status: "running",
      startedAt: Date.now(),
      steps: { classify: "pending", extract: "pending", rank: "pending" },
      message: "Starting diagnosis"
    };
    this.setState({ ...this.state, diagnosis: run, updatedAt: Date.now() });

    try {
      await this.runWorkflow("DIAGNOSIS_WORKFLOW", params, {
        id: workflowId,
        metadata: { incident: this.name }
      });
    } catch (err) {
      this.setState({ ...this.state, diagnosis: previous });
      const reason = err instanceof Error ? err.message : String(err);
      console.error("Failed to start diagnosis workflow", reason);
      return { started: false, reason: `Could not start the workflow: ${reason}` };
    }

    await this.syncIndex();
    return { started: true, workflowId };
  }

  private async appendMessage(role: "user" | "assistant", text: string) {
    const message: UIMessage = {
      id: crypto.randomUUID(),
      role,
      parts: [{ type: "text", text }]
    };
    await this.persistMessages([...this.messages, message]);
  }

  private maybeSetTitleFrom(text: string) {
    if (this.state.title !== DEFAULT_TITLE) return;
    const firstLine = text
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.length > 0);
    if (!firstLine) return;
    const title = firstLine.length > 60 ? `${firstLine.slice(0, 57)}...` : firstLine;
    this.setState({ ...this.state, title });
  }

  private touch() {
    this.setState({ ...this.state, updatedAt: Date.now() });
  }

  private workspaceId(): string | null {
    const rows = this.sql<{ value: string }>`SELECT value FROM meta WHERE key = 'workspace'`;
    return rows[0]?.value ?? null;
  }

  /** Pushes this incident's summary to its workspace's IncidentIndex. */
  private async syncIndex() {
    const workspace = this.workspaceId();
    if (!workspace) return;
    const s = this.state;
    const summary: IncidentSummary = {
      id: this.name,
      title: s.title,
      category: s.category,
      status: this.isDiagnosing() ? "diagnosing" : s.latestFindings ? "diagnosed" : "open",
      updatedAt: s.updatedAt
    };
    try {
      const index = await getAgentByName(this.env.IncidentIndex, workspace);
      await index.upsert(summary);
    } catch (err) {
      // The sidebar is a convenience; never fail a chat turn because of it.
      console.warn("IncidentIndex update failed", err);
    }
  }
}

function latestUserText(messages: UIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user") continue;
    return m.parts
      .filter((p): p is { type: "text"; text: string } => p.type === "text")
      .map((p) => p.text)
      .join("\n")
      .trim();
  }
  return "";
}
