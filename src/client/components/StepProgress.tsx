import type { DiagnosisRun, DiagnosisStepName } from "../../shared/types";

const STEPS: { key: DiagnosisStepName; label: string }[] = [
  { key: "classify", label: "Classify issue" },
  { key: "extract", label: "Extract facts" },
  { key: "rank", label: "Rank fixes" }
];

const ICON = { pending: "○", running: "◐", complete: "●", error: "✕" } as const;

export function StepProgress({ run }: { run: DiagnosisRun }) {
  return (
    <div className={`steps steps-${run.status}`}>
      <span className="steps-label">Workflow</span>
      {STEPS.map((s, i) => (
        <span key={s.key} className={`step step-${run.steps[s.key]}`}>
          {i > 0 && <span className="step-sep">→</span>}
          <span className="step-icon">{ICON[run.steps[s.key]]}</span>
          {s.label}
        </span>
      ))}
      <span className="steps-message">
        {run.status === "error" ? `Failed: ${run.error ?? "unknown error"}` : run.message}
      </span>
    </div>
  );
}
