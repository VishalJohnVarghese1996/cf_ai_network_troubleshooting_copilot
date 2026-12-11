import { useCallback, useEffect, useState } from "react";
import { IncidentView } from "./components/IncidentView";
import { Sidebar } from "./components/Sidebar";
import {
  getIncidentIdFromUrl,
  getWorkspaceId,
  newIncidentId,
  setIncidentIdInUrl
} from "./ids";

export function App() {
  const [workspaceId] = useState(getWorkspaceId);
  const [incidentId, setIncidentId] = useState(() => {
    const id = getIncidentIdFromUrl() ?? newIncidentId();
    setIncidentIdInUrl(id, true);
    return id;
  });

  // Back/forward buttons move between incidents.
  useEffect(() => {
    const onPop = () => {
      const id = getIncidentIdFromUrl();
      if (id) setIncidentId(id);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const openIncident = useCallback((id: string) => {
    setIncidentIdInUrl(id);
    setIncidentId(id);
  }, []);

  return (
    <div className="app">
      <Sidebar
        workspaceId={workspaceId}
        activeId={incidentId}
        onOpen={openIncident}
        onNew={() => openIncident(newIncidentId())}
      />
      {/* key: remount (and reconnect to a different Durable Object) per incident */}
      <IncidentView key={incidentId} incidentId={incidentId} workspaceId={workspaceId} />
    </div>
  );
}
