import { describe, expect, it } from "vitest";
import {
  coerceJson,
  normalizeCategory,
  parseClassification,
  parseExtraction,
  parseRemediation
} from "../src/workflow/schemas";

describe("coerceJson", () => {
  it("passes objects through", () => {
    expect(coerceJson({ a: 1 })).toEqual({ a: 1 });
  });
  it("parses fenced and prefixed JSON strings", () => {
    expect(coerceJson('Here you go:\n```json\n{"a": 2}\n```')).toEqual({ a: 2 });
    expect(coerceJson('noise {"a": 3} trailing')).toEqual({ a: 3 });
  });
  it("throws when there is no JSON object", () => {
    expect(() => coerceJson("no json here")).toThrow();
  });
});

describe("normalizeCategory", () => {
  it.each([
    ["TLS", "TLS"],
    ["ssl", "TLS"],
    ["Load Balancer", "LOAD_BALANCER"],
    ["load-balancer", "LOAD_BALANCER"],
    ["WAF", "FIREWALL_WAF"],
    ["bgp", "ROUTING_BGP"],
    ["something else", "OTHER"],
    [42, "OTHER"]
  ])("%s -> %s", (input, expected) => {
    expect(normalizeCategory(input)).toBe(expected);
  });
});

describe("parseClassification", () => {
  it("normalises categories, confidence and stray punctuation", () => {
    const c = parseClassification({
      title: ": Expired TLS cert on api.example.com",
      category: "ssl",
      secondaryCategories: ["TLS", "dns", "OTHER"],
      confidence: 95,
      rationale: "curl says certificate has expired"
    });
    expect(c.title).toBe("Expired TLS cert on api.example.com");
    expect(c.category).toBe("TLS");
    expect(c.secondaryCategories).toEqual(["DNS"]); // primary and OTHER removed
    expect(c.confidence).toBe(0.95);
  });
  it("capitalises the first letter of the title", () => {
    const c = parseClassification({ title: "hitting 502s from checkout pool", category: "LB", secondaryCategories: [], confidence: 0.9, rationale: "x" });
    expect(c.title).toBe("Hitting 502s from checkout pool");
  });
  it("falls back to a default title", () => {
    const c = parseClassification({ title: "", category: "DNS", secondaryCategories: [], confidence: 0.5, rationale: "x" });
    expect(c.title).toBe("Untitled incident");
  });
});

describe("parseExtraction", () => {
  const base = { summary: ": Something broke", errorSignals: ["E1", ""], affectedComponents: [], missingInfo: [] };
  it("sorts facts by significance and cleans lists", () => {
    const e = parseExtraction({
      ...base,
      facts: [
        { label: "a", value: "1", evidence: "", significance: "low" },
        { label: "b", value: "2", evidence: "", significance: "HIGH" },
        { label: "c", value: "3", evidence: "", significance: "weird" }
      ]
    });
    expect(e.summary).toBe("Something broke");
    expect(e.facts.map((f) => f.label)).toEqual(["b", "c", "a"]);
    expect(e.facts[1].significance).toBe("medium");
    expect(e.errorSignals).toEqual(["E1"]);
  });
  it("rejects an empty facts list so the workflow step retries", () => {
    expect(() => parseExtraction({ ...base, facts: [] })).toThrow();
  });
});

describe("parseRemediation", () => {
  const fix = (rank: number, confidence: number) => ({
    rank, title: `fix ${rank}`, reasoning: "r", steps: ["s"], commands: [], confidence, risk: "low"
  });
  it("orders fixes and renumbers ranks 1..n (max 5)", () => {
    const r = parseRemediation({
      rootCauseHypothesis: "cause",
      fixes: [fix(3, 0.2), fix(1, 0.9), fix(2, 0.5), fix(5, 0.1), fix(4, 0.1), fix(6, 0.1)],
      verification: ["v"]
    });
    expect(r.fixes.map((f) => f.title)).toEqual(["fix 1", "fix 2", "fix 3", "fix 4", "fix 5"]);
    expect(r.fixes.map((f) => f.rank)).toEqual([1, 2, 3, 4, 5]);
  });
  it("rejects an empty fixes list", () => {
    expect(() => parseRemediation({ rootCauseHypothesis: "x", fixes: [], verification: [] })).toThrow();
  });
});
