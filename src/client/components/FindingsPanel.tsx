import { useState } from "react";
import { CATEGORY_LABELS, type Findings, type Fix } from "../../shared/types";
import { pct, timeAgo } from "../util";

interface Props {
  findings: Findings | null;
  diagnosing: boolean;
}

export function FindingsPanel({ findings, diagnosing }: Props) {
  if (!findings) {
    return (
      <aside className="findings">
        <h2>Findings</h2>
        <p className="muted">
          {diagnosing
            ? "Diagnosis in progress. Results will appear here."
            : "No diagnosis yet. Paste evidence and press Diagnose."}
        </p>
      </aside>
    );
  }

  const { classification: c, extraction: e, remediation: r } = findings;

  return (
    <aside className="findings">
      <h2>Findings</h2>
      <div className="muted small">
        Diagnosed {timeAgo(findings.createdAt)}
        {diagnosing && " · new diagnosis running…"}
      </div>

      <section>
        <h3>Classification</h3>
        <div className="classification">
          <span className={`badge badge-${c.category.toLowerCase()}`}>{CATEGORY_LABELS[c.category]}</span>
          <Meter value={c.confidence} />
        </div>
        {c.secondaryCategories.length > 0 && (
          <div className="small muted">
            Also: {c.secondaryCategories.map((s) => CATEGORY_LABELS[s]).join(", ")}
          </div>
        )}
        <p className="small">{c.rationale}</p>
      </section>

      <section>
        <h3>Root cause</h3>
        <p>{r.rootCauseHypothesis}</p>
      </section>

      <section>
        <h3>Ranked fixes</h3>
        <ol className="fixes">
          {r.fixes.map((fix) => (
            <FixCard key={fix.rank} fix={fix} defaultOpen={fix.rank === 1} />
          ))}
        </ol>
      </section>

      <section>
        <h3>Key facts</h3>
        <p className="small">{e.summary}</p>
        <table className="facts">
          <tbody>
            {e.facts.map((f, i) => (
              <tr key={i} title={f.evidence}>
                <td>
                  <span className={`sig sig-${f.significance}`} />
                  {f.label}
                </td>
                <td>
                  <code>{f.value}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {e.errorSignals.length > 0 && (
        <section>
          <h3>Error signals</h3>
          <ul className="chips">
            {e.errorSignals.map((s, i) => (
              <li key={i}>
                <code>{s}</code>
              </li>
            ))}
          </ul>
        </section>
      )}

      {r.verification.length > 0 && (
        <section>
          <h3>Verify the fix</h3>
          <ul>
            {r.verification.map((v, i) => (
              <li key={i}>{v}</li>
            ))}
          </ul>
        </section>
      )}

      {e.missingInfo.length > 0 && (
        <section>
          <h3>Would help to know</h3>
          <ul>
            {e.missingInfo.map((v, i) => (
              <li key={i}>{v}</li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

function FixCard({ fix, defaultOpen }: { fix: Fix; defaultOpen: boolean }) {
  const [copied, setCopied] = useState<number | null>(null);
  return (
    <li className="fix">
      <details open={defaultOpen}>
        <summary>
          <span className="fix-title">{fix.title}</span>
          <span className="fix-meta">
            <Meter value={fix.confidence} />
            <span className={`risk risk-${fix.risk}`}>{fix.risk} risk</span>
          </span>
        </summary>
        <p className="small">{fix.reasoning}</p>
        {fix.steps.length > 0 && (
          <ol className="fix-steps">
            {fix.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        )}
        {fix.commands.map((cmd, i) => (
          <div key={i} className="command">
            <code>{cmd}</code>
            <button
              type="button"
              className="link"
              onClick={() => {
                navigator.clipboard.writeText(cmd);
                setCopied(i);
                setTimeout(() => setCopied(null), 1200);
              }}
            >
              {copied === i ? "copied" : "copy"}
            </button>
          </div>
        ))}
      </details>
    </li>
  );
}

function Meter({ value }: { value: number }) {
  return (
    <span className="meter" title={`Confidence ${pct(value)}`}>
      <span className="meter-bar">
        <span style={{ width: pct(value) }} />
      </span>
      <span className="meter-value">{pct(value)}</span>
    </span>
  );
}
