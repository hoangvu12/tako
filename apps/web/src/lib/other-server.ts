import { useEffect, useState } from "react";

export function desktopShowsOtherServer(): boolean {
  return typeof window !== "undefined" && window.takoDesktop?.app?.ownPage === false;
}

export function useOtherServerName(enabled = true): string | null {
  const other = enabled && desktopShowsOtherServer();
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!other) return;
    let alive = true;
    void window.takoDesktop?.workspaces?.state()
      .then((state) => { if (alive && !state.local && state.name?.trim()) setName(state.name.trim()); })
      .catch(() => {});
    return () => { alive = false; };
  }, [other]);
  return other ? (name ?? window.location.host) : null;
}
