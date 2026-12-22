import { api } from "@/state/api";

const MIN_GAP_MS = 30_000;
const last = new Map<typeof api, number>();

/** Asks the server to read model lists over a minute old again; a change comes back as a config event. Background, so it
 * never wakes a sleeping dusk cloud, and at most once per 30 seconds. */
export function nudgeModelLists(send: typeof api = api, now = Date.now()): void {
  if (now - (last.get(send) ?? -Infinity) < MIN_GAP_MS) return;
  last.set(send, now);
  void send("/api/instances/refresh-models", { method: "POST", body: "{}", background: true }).catch(() => {});
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("online", () => nudgeModelLists());
