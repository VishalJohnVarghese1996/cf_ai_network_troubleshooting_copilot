// JSON schemas sent to Workers AI (JSON mode) plus zod validators for the replies.
//
// Workers AI JSON mode does not guarantee schema compliance, so every reply is
// validated and lightly normalised here. A reply that cannot be repaired throws,
// which makes the Workflow step retry.

import { z } from "zod";
import {
  ISSUE_CATEGORIES,
  type Classification,
  type ExtractedFacts,
  type IssueCategory,
  type RankedFixes
} from "../shared/types";

// ---------------------------------------------------------------------------
// Helpers

const CATEGORY_ALIASES: Record<string, IssueCategory> = {
  SSL: "TLS",
  CERT: "TLS",
  CERTIFICATE: "TLS",
  HTTPS: "TLS",
  LB: "LOAD_BALANCER",
  LOADBALANCER: "LOAD_BALANCER",
  ORIGIN: "LOAD_BALANCER",
  CDN: "CDN_CACHE",
  CACHE: "CDN_CACHE",
  CACHING: "CDN_CACHE",
  FIREWALL: "FIREWALL_WAF",
  WAF: "FIREWALL_WAF",
  TCP: "CONNECTIVITY",
  NETWORK: "CONNECTIVITY",
  BGP: "ROUTING_BGP",
  ROUTING: "ROUTING_BGP",
  LATENCY: "PERFORMANCE"
};

export function normalizeCategory(value: unknown): IssueCategory {
  if (typeof value !== "string") return "OTHER";
  const key = value
    .trim()
    .toUpperCase()
    .replace(/[\s/-]+/g, "_");
  if ((ISSUE_CATEGORIES as readonly string[]).includes(key)) {
    return key as IssueCategory;
  }
  const first = key.split("_")[0];
  return CATEGORY_ALIASES[key] ?? CATEGORY_ALIASES[first] ?? "OTHER";
}

/** Trims whitespace and stray leading punctuation the model sometimes emits (": The cert..."). */
const cleanString = z.coerce.string().transform((s) => s.replace(/^[\s:;,.-]+/, "").trim());

/** Accepts 0..1 or 0..100 and clamps to 0..1. */
const confidence = z.coerce
  .number()
  .catch(0.5)
  .transform((n) => {
    const v = n > 1 ? n / 100 : n;
    return Math.min(1, Math.max(0, v));
  });

const stringList = z
  .array(z.coerce.string())
  .catch([])
  .transform((xs) => xs.map((x) => x.trim()).filter(Boolean));

const level = z
  .string()
  .transform((s) => s.toLowerCase())
  .pipe(z.enum(["high", "medium", "low"]))
  .catch("medium");

// ---------------------------------------------------------------------------
// Step 1: classify

export const classificationJsonSchema = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description: "Short incident title, max 70 characters"
    },
    category: { type: "string", enum: [...ISSUE_CATEGORIES] },
    secondaryCategories: {
      type: "array",
      items: { type: "string", enum: [...ISSUE_CATEGORIES] }
    },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    rationale: { type: "string" }
  },
  required: ["title", "category", "secondaryCategories", "confidence", "rationale"]
} as const;

const classificationSchema = z.object({
  title: cleanString.transform((s) => s.slice(0, 90)),
  category: z.unknown().transform(normalizeCategory),
  secondaryCategories: z
    .array(z.unknown())
    .catch([])
    .transform((xs) => [...new Set(xs.map(normalizeCategory))]),
  confidence,
  rationale: cleanString
});

export function parseClassification(raw: unknown): Classification {
  const c = classificationSchema.parse(coerceJson(raw));
  return {
    ...c,
    title: c.title ? c.title[0].toUpperCase() + c.title.slice(1) : "Untitled incident",
    secondaryCategories: c.secondaryCategories.filter(
      (s) => s !== c.category && s !== "OTHER"
    )
  };
}

// ---------------------------------------------------------------------------
// Step 2: extract facts

export const extractionJsonSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    facts: {
      type: "array",
      minItems: 3,
      maxItems: 12,
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          value: { type: "string" },
          evidence: { type: "string" },
          significance: { type: "string", enum: ["high", "medium", "low"] }
        },
        required: ["label", "value", "evidence", "significance"]
      }
    },
    errorSignals: { type: "array", items: { type: "string" } },
    affectedComponents: { type: "array", items: { type: "string" } },
    missingInfo: { type: "array", items: { type: "string" } }
  },
  required: ["summary", "facts", "errorSignals", "affectedComponents", "missingInfo"]
} as const;

const extractionSchema = z.object({
  summary: cleanString,
  facts: z
    .array(
      z.object({
        label: z.coerce.string(),
        value: z.coerce.string(),
        evidence: z.coerce.string().catch(""),
        significance: level
      })
    )
    .min(1),
  errorSignals: stringList,
  affectedComponents: stringList,
  missingInfo: stringList
});

export function parseExtraction(raw: unknown): ExtractedFacts {
  const e = extractionSchema.parse(coerceJson(raw));
  const order = { high: 0, medium: 1, low: 2 };
  return {
    ...e,
    facts: [...e.facts].sort((a, b) => order[a.significance] - order[b.significance])
  };
}

// ---------------------------------------------------------------------------
// Step 3: rank fixes

export const remediationJsonSchema = {
  type: "object",
  properties: {
    rootCauseHypothesis: { type: "string" },
    fixes: {
      type: "array",
      minItems: 3,
      maxItems: 5,
      items: {
        type: "object",
        properties: {
          rank: { type: "integer" },
          title: { type: "string" },
          reasoning: { type: "string" },
          steps: { type: "array", items: { type: "string" } },
          commands: { type: "array", items: { type: "string" } },
          confidence: { type: "number", minimum: 0, maximum: 1 },
          risk: { type: "string", enum: ["low", "medium", "high"] }
        },
        required: ["rank", "title", "reasoning", "steps", "commands", "confidence", "risk"]
      }
    },
    verification: { type: "array", minItems: 1, items: { type: "string" } }
  },
  required: ["rootCauseHypothesis", "fixes", "verification"]
} as const;

const remediationSchema = z.object({
  rootCauseHypothesis: cleanString,
  fixes: z
    .array(
      z.object({
        rank: z.coerce.number().catch(99),
        title: cleanString,
        reasoning: cleanString,
        steps: stringList,
        commands: stringList,
        confidence,
        risk: level
      })
    )
    .min(1),
  verification: stringList
});

export function parseRemediation(raw: unknown): RankedFixes {
  const r = remediationSchema.parse(coerceJson(raw));
  // Trust the model's ranking, but renumber so ranks are always 1..n.
  const fixes = [...r.fixes]
    .sort((a, b) => a.rank - b.rank || b.confidence - a.confidence)
    .slice(0, 5)
    .map((f, i) => ({ ...f, rank: i + 1 }));
  return { ...r, fixes };
}

// ---------------------------------------------------------------------------

/**
 * Workers AI returns JSON-mode output either as an object or as a string
 * (sometimes wrapped in a ``` fence). Turn either into a plain value.
 */
export function coerceJson(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const text = raw.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) {
    throw new Error("Model reply contained no JSON object");
  }
  return JSON.parse(body.slice(start, end + 1));
}
