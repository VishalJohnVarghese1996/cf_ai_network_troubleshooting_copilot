// IncidentIndex: one small Agent (Durable Object) per browser workspace that
// lists that workspace's incidents for the sidebar. Its state is synced live
// to connected clients, so titles and statuses update as diagnoses finish.

import { Agent, callable, type Connection } from "agents";
import type { IncidentSummary } from "../shared/types";

const MAX_INCIDENTS = 200;

export interface IncidentIndexState {
  incidents: IncidentSummary[];
}

export class IncidentIndex extends Agent<Env, IncidentIndexState> {
  initialState: IncidentIndexState = { incidents: [] };

  /** Clients may read state but only the server may change it. */
  validateStateChange(_next: IncidentIndexState, source: Connection | "server"): void {
    if (source !== "server") throw new Error("State is read-only for clients");
  }

  /** Called by IncidentAgent over RPC whenever an incident changes. */
  async upsert(summary: IncidentSummary): Promise<void> {
    const others = this.state.incidents.filter((i) => i.id !== summary.id);
    const incidents = [summary, ...others]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_INCIDENTS);
    this.setState({ incidents });
  }

  @callable()
  async remove(id: string): Promise<void> {
    this.setState({
      incidents: this.state.incidents.filter((i) => i.id !== id)
    });
  }
}
