import { useAgent } from "agents/react";
import type { IncidentIndex, IncidentIndexState } from "../../agent/incident-index";
import { CATEGORY_LABELS } from "../../shared/types";
import { timeAgo } from "../util";

interface Props {
  workspaceId: string;
  activeId: string;
  onOpen: (id: string) => void;
  onNew: () => void;
}

export function Sidebar({ workspaceId, activeId, onOpen, onNew }: Props) {
  const index = useAgent<IncidentIndex, IncidentIndexState>({
    agent: "incident-index",
    name: workspaceId
  });
  const incidents = index.state?.incidents ?? [];

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-icon">🛰️</span>
        <div>
          <div className="brand-title">Network Troubleshooting Copilot</div>
          <div className="brand-sub">Workers AI · Workflows · Agents</div>
        </div>
      </div>

      <button type="button" className="btn btn-primary new-incident" onClick={onNew}>
        + New incident
      </button>

      <div className="sidebar-label">Incidents</div>
      <ul className="incident-list">
        {incidents.length === 0 && (
          <li className="empty">No incidents yet. Paste some logs to start one.</li>
        )}
        {incidents.map((inc) => (
          <li key={inc.id} className={inc.id === activeId ? "active" : ""}>
            <button type="button" className="incident-item" onClick={() => onOpen(inc.id)}>
              <span className="incident-title">{inc.title}</span>
              <span className="incident-meta">
                <span className={`dot dot-${inc.status}`} />
                {inc.category ? CATEGORY_LABELS[inc.category] : inc.status}
                {" · "}
                {timeAgo(inc.updatedAt)}
              </span>
            </button>
            <button
              type="button"
              className="incident-remove"
              title="Remove from list (history is kept)"
              onClick={() => index.stub.remove(inc.id)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>

      <div className="sidebar-foot">
        Workspace <code>{workspaceId.slice(0, 8)}</code>
        <button
          type="button"
          className="link"
          title="Copy a link that opens this workspace on another device"
          onClick={() => {
            const url = new URL(location.href);
            url.searchParams.set("workspace", workspaceId);
            navigator.clipboard.writeText(url.toString());
          }}
        >
          copy link
        </button>
      </div>
    </aside>
  );
}
