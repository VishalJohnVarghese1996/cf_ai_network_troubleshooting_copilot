import { useAgentChat } from "@cloudflare/ai-chat/react";
import { useAgent } from "agents/react";
import { useEffect, useRef, useState } from "react";
import type { IncidentAgent } from "../../agent/incident-agent";
import { CATEGORY_LABELS, type IncidentState } from "../../shared/types";
import { SAMPLES } from "../samples";
import { ChatMessages } from "./ChatMessages";
import { FindingsPanel } from "./FindingsPanel";
import { StepProgress } from "./StepProgress";

interface Props {
  incidentId: string;
  workspaceId: string;
}

export function IncidentView({ incidentId, workspaceId }: Props) {
  const agent = useAgent<IncidentAgent, IncidentState>({
    agent: "incident-agent",
    name: incidentId
  });
  const state = agent.state;

  const { messages, sendMessage, status, stop } = useAgentChat({ agent });

  const [input, setInput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [showFindings, setShowFindings] = useState(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Tell the incident which workspace sidebar it belongs to.
  useEffect(() => {
    let cancelled = false;
    agent.ready
      .then(() => {
        if (!cancelled) return agent.stub.attachWorkspace(workspaceId);
      })
      .catch((err: unknown) => console.warn("attachWorkspace failed", err));
    return () => {
      cancelled = true;
    };
  }, [agent, workspaceId]);

  const busy = status === "submitted" || status === "streaming";
  const diagnosing = state?.diagnosis?.status === "running";

  function send() {
    const text = input.trim();
    if (!text || busy) return;
    setNotice(null);
    sendMessage({ text });
    setInput("");
  }

  async function diagnose() {
    const text = input.trim();
    if (!text || diagnosing || starting) return;
    setNotice(null);
    setStarting(true);
    try {
      const res = await agent.stub.startDiagnosis(text);
      if (res.started) setInput("");
      else setNotice(res.reason);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  }

  return (
    <main className="incident">
      <section className="chat">
        <header className="incident-header">
          <div className="incident-heading">
            <h1>{state?.title ?? "Loading…"}</h1>
            {state?.category && (
              <span className={`badge badge-${state.category.toLowerCase()}`}>
                {CATEGORY_LABELS[state.category]}
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-ghost findings-toggle"
            onClick={() => setShowFindings((v) => !v)}
          >
            {showFindings ? "Hide findings" : "Show findings"}
          </button>
        </header>

        {state?.diagnosis && state.diagnosis.status !== "complete" && (
          <StepProgress run={state.diagnosis} />
        )}

        <ChatMessages messages={messages} busy={busy} />

        {messages.length === 0 && (
          <div className="welcome">
            <h2>Paste the evidence</h2>
            <p>
              Drop in logs, configs, <code>curl -v</code>, <code>dig</code>, <code>openssl</code> or{" "}
              <code>traceroute</code> output and press <b>Diagnose</b>. A Cloudflare Workflow will
              classify the issue, extract the key facts and rank fixes. Then ask follow-up
              questions in the chat. Everything is saved to this incident.
            </p>
            <div className="samples">
              <span>Try a sample:</span>
              {SAMPLES.map((s) => (
                <button
                  type="button"
                  key={s.label}
                  className="btn btn-ghost"
                  onClick={() => {
                    setInput(s.text);
                    textareaRef.current?.focus();
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {notice && <div className="notice">{notice}</div>}
          <textarea
            ref={textareaRef}
            value={input}
            placeholder="Paste logs / config / curl output, or ask a question…  (Enter to send, Shift+Enter for a new line)"
            rows={input.split("\n").length > 3 ? 8 : 3}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="composer-actions">
            <span className="hint">{input.length > 0 ? `${input.length.toLocaleString()} chars` : ""}</span>
            {busy ? (
              <button type="button" className="btn" onClick={() => stop()}>
                Stop
              </button>
            ) : (
              <button type="submit" className="btn" disabled={!input.trim()}>
                Send
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={!input.trim() || diagnosing || starting}
              onClick={diagnose}
              title="Run the classify → extract → rank workflow on this evidence"
            >
              {diagnosing ? "Diagnosing…" : "Diagnose"}
            </button>
          </div>
        </form>
      </section>

      {showFindings && (
        <FindingsPanel findings={state?.latestFindings ?? null} diagnosing={diagnosing} />
      )}
    </main>
  );
}
