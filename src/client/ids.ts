// Browser-side identifiers: a workspace (groups incidents in the sidebar) and
// the incident currently open (kept in the URL so it can be bookmarked).

const WORKSPACE_KEY = "ntc.workspace";

export function getWorkspaceId(): string {
  const fromUrl = new URLSearchParams(location.search).get("workspace");
  if (fromUrl && /^[\w-]{8,64}$/.test(fromUrl)) {
    localStorage.setItem(WORKSPACE_KEY, fromUrl);
    return fromUrl;
  }
  let id = localStorage.getItem(WORKSPACE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(WORKSPACE_KEY, id);
  }
  return id;
}

export function getIncidentIdFromUrl(): string | null {
  const id = new URLSearchParams(location.search).get("incident");
  return id && /^[\w-]{8,64}$/.test(id) ? id : null;
}

export function setIncidentIdInUrl(id: string, replace = false) {
  const url = new URL(location.href);
  url.searchParams.set("incident", id);
  url.searchParams.delete("workspace");
  if (replace) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
}

export function newIncidentId(): string {
  return crypto.randomUUID();
}
