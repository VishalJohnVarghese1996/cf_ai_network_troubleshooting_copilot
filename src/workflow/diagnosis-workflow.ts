// Cloudflare Workflow: classify → extract facts → rank fixes.
//
// Each step is a durable `step.do`: its result is saved by Workflows, so if a
// later step fails and retries, earlier LLM calls are not repeated.
// Progress goes back to the IncidentAgent with reportProgress() (live UI updates)
// and the final result with step.reportComplete() (durable).

import {
  AgentWorkflow,
  type AgentWorkflowEvent,
  type AgentWorkflowStep
} from "agents/workflows";
import type { WorkflowStepConfig } from "cloudflare:workers";
import type { IncidentAgent } from "../agent/incident-agent";
import { CLASSIFY_PROMPT, RANK_PROMPT, extractPrompt } from "../agent/prompts";
import {
  CATEGORY_LABELS,
  type DiagnosisParams,
  type DiagnosisProgress,
  type Findings
} from "../shared/types";
import {
  classificationJsonSchema,
  extractionJsonSchema,
  parseClassification,
  parseExtraction,
  parseRemediation,
  remediationJsonSchema
} from "./schemas";

export const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/** Llama 3.3 fp8-fast has a 24k token context. Keep the evidence well under it. */
export const MAX_INPUT_CHARS = 24_000;

const STEP_CONFIG: WorkflowStepConfig = {
  retries: { limit: 3, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes"
};

export class DiagnosisWorkflow extends AgentWorkflow<
  IncidentAgent,
  DiagnosisParams,
  DiagnosisProgress
> {
  async run(event: AgentWorkflowEvent<DiagnosisParams>, step: AgentWorkflowStep) {
    const evidence = truncateEvidence(event.payload.input);
    const userBlock = event.payload.context
      ? `Context from the conversation:\n${event.payload.context}\n\nEvidence:\n${evidence}`
      : evidence;

    // Step 1: classify the issue type.
    await this.reportProgress({ step: "classify", status: "running", message: "Classifying issue type" });
    const classification = await step.do("classify issue", STEP_CONFIG, () =>
      this.llmStep("classify", CLASSIFY_PROMPT, userBlock, classificationJsonSchema, 600, parseClassification)
    );
    await this.reportProgress({
      step: "classify",
      status: "complete",
      message: `${CATEGORY_LABELS[classification.category]} (${Math.round(classification.confidence * 100)}%)`,
      category: classification.category,
      title: classification.title
    });

    // Step 2: extract key facts, guided by the category.
    await this.reportProgress({ step: "extract", status: "running", message: "Extracting key facts" });
    const extraction = await step.do("extract facts", STEP_CONFIG, () =>
      this.llmStep(
        "extract",
        extractPrompt(`${classification.category} (${CATEGORY_LABELS[classification.category]})`),
        userBlock,
        extractionJsonSchema,
        2000,
        parseExtraction
      )
    );
    await this.reportProgress({
      step: "extract",
      status: "complete",
      message: `${extraction.facts.length} facts, ${extraction.errorSignals.length} error signals`
    });

    // Step 3: suggest ranked fixes with reasoning.
    await this.reportProgress({ step: "rank", status: "running", message: "Ranking fixes" });
    const remediation = await step.do("rank fixes", STEP_CONFIG, () =>
      this.llmStep(
        "rank",
        RANK_PROMPT,
        JSON.stringify({ classification, extraction }, null, 1) +
          `\n\nOriginal evidence:\n${evidence}`,
        remediationJsonSchema,
        3000,
        parseRemediation
      )
    );
    await this.reportProgress({
      step: "rank",
      status: "complete",
      message: `${remediation.fixes.length} fixes ranked`
    });

    const findings: Findings = {
      id: `${this.workflowId}`,
      workflowId: this.workflowId,
      createdAt: event.timestamp.getTime(),
      inputPreview: event.payload.input.slice(0, 280),
      classification,
      extraction,
      remediation
    };

    // Durable, idempotent: triggers IncidentAgent.onWorkflowComplete().
    await step.reportComplete(findings);
    return findings;
  }

  /** Calls Llama 3.3 in JSON mode and returns the raw `response` field. */
  private async llmJson(
    system: string,
    user: string,
    schema: object,
    maxTokens: number
  ): Promise<unknown> {
    const result = (await this.env.AI.run(MODEL, {
      messages: [
        { role: "system", content: system },
        { role: "user", content: user }
      ],
      response_format: { type: "json_schema", json_schema: schema },
      max_tokens: maxTokens,
      temperature: 0.2
    } as never)) as { response?: unknown };

    if (result?.response === undefined || result.response === null || result.response === "") {
      throw new Error("Workers AI returned an empty response");
    }
    return result.response;
  }

  /** Runs one JSON-mode call and validates it; a readable error makes the step retry. */
  private async llmStep<T>(
    label: string,
    system: string,
    user: string,
    schema: object,
    maxTokens: number,
    parse: (raw: unknown) => T
  ): Promise<T> {
    const raw = await this.llmJson(system, user, schema, maxTokens);
    try {
      return parse(raw);
    } catch (err) {
      const preview = (typeof raw === "string" ? raw : JSON.stringify(raw)).slice(0, 400);
      console.warn(`[${label}] model output failed validation`, describeError(err), preview);
      throw new Error(`${label}: model output did not match the expected format (${describeError(err)})`);
    }
  }
}

function describeError(err: unknown): string {
  if (err && typeof err === "object" && "issues" in err && Array.isArray(err.issues)) {
    return err.issues
      .slice(0, 3)
      .map((i: { path?: unknown[]; message?: string }) => `${(i.path ?? []).join(".") || "root"}: ${i.message}`)
      .join("; ");
  }
  return err instanceof Error ? err.message : String(err);
}

/** Keeps the start and the end of very long pastes (errors are often at the end). */
export function truncateEvidence(input: string, max = MAX_INPUT_CHARS): string {
  const text = input.trim();
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.6);
  const tail = max - head;
  return `${text.slice(0, head)}\n\n[... ${text.length - max} characters truncated ...]\n\n${text.slice(-tail)}`;
}
