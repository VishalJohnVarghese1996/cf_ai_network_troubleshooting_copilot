import type { UIMessage } from "ai";
import { useEffect, useRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const LONG_MESSAGE_LINES = 14;

export function ChatMessages({ messages, busy }: { messages: UIMessage[]; busy: boolean }) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  const last = messages[messages.length - 1];
  const waiting = busy && (!last || last.role === "user");

  return (
    <div className="messages">
      {messages.map((m) => (
        <div key={m.id} className={`message message-${m.role}`}>
          <div className="message-role">{m.role === "user" ? "You" : "Copilot"}</div>
          <div className="message-body">
            {m.parts.map((part, i) => {
              if (part.type === "text") {
                return <MessageText key={i} text={part.text} collapsible={m.role === "user"} />;
              }
              if (part.type.startsWith("tool-")) {
                return <ToolChip key={i} part={part as ToolPart} />;
              }
              return null;
            })}
          </div>
        </div>
      ))}
      {waiting && (
        <div className="message message-assistant">
          <div className="message-role">Copilot</div>
          <div className="message-body typing">
            <span />
            <span />
            <span />
          </div>
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
}

function MessageText({ text, collapsible }: { text: string; collapsible: boolean }) {
  const md = (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
  const lines = text.split("\n").length;
  if (!collapsible || lines <= LONG_MESSAGE_LINES) return md;
  return (
    <details className="long-message">
      <summary>
        {text.split("\n").find((l) => l.trim() && !l.startsWith("```"))?.slice(0, 80) ?? "Evidence"}
        <span className="muted"> · {lines} lines, click to expand</span>
      </summary>
      {md}
    </details>
  );
}

interface ToolPart {
  type: string;
  state?: string;
  output?: { started?: boolean; reason?: string };
}

function ToolChip({ part }: { part: ToolPart }) {
  const name = part.type.replace(/^tool-/, "");
  // A refused call (e.g. a question instead of evidence) is noise for the user.
  if (part.state === "output-available" && part.output?.started === false) return null;
  let label = `Calling ${name}…`;
  if (part.state === "output-available") {
    label =
      part.output?.started === false
        ? `${name}: ${part.output.reason ?? "not started"}`
        : name === "run_diagnosis"
          ? "Started diagnosis workflow"
          : `${name} done`;
  } else if (part.state === "output-error") {
    label = `${name} failed`;
  }
  return <div className="tool-chip">⚙ {label}</div>;
}
