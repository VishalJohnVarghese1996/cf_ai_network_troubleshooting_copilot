// Turns a completed diagnosis into the markdown message posted in the chat.

import { CATEGORY_LABELS, type Findings } from "./types";

const pct = (n: number) => `${Math.round(n * 100)}%`;

export function findingsToMarkdown(f: Findings): string {
  const { classification: c, extraction: e, remediation: r } = f;
  const lines: string[] = [];

  lines.push(`### Diagnosis: ${c.title}`);
  lines.push(
    `**Issue type:** ${CATEGORY_LABELS[c.category]} (${pct(c.confidence)} confidence)` +
      (c.secondaryCategories.length
        ? ` · also involves ${c.secondaryCategories.map((s) => CATEGORY_LABELS[s]).join(", ")}`
        : "")
  );
  lines.push("", `_${c.rationale}_`, "");

  lines.push(`**What's happening:** ${e.summary}`, "");

  const keyFacts = e.facts.filter((x) => x.significance !== "low").slice(0, 6);
  if (keyFacts.length) {
    lines.push("**Key facts**");
    for (const fact of keyFacts) lines.push(`- **${fact.label}:** \`${fact.value}\``);
    lines.push("");
  }

  lines.push(`**Most likely root cause:** ${r.rootCauseHypothesis}`, "");

  lines.push("**Ranked fixes**");
  for (const fix of r.fixes) {
    lines.push(
      `${fix.rank}. **${fix.title}** (confidence ${pct(fix.confidence)}, ${fix.risk} risk)`,
      `   ${fix.reasoning}`
    );
  }
  lines.push("");

  if (e.missingInfo.length) {
    lines.push(`**To confirm, share:** ${e.missingInfo.slice(0, 3).join("; ")}`, "");
  }
  lines.push("_Full facts, steps and commands are in the Findings panel. Ask me about any fix._");

  return lines.join("\n");
}
