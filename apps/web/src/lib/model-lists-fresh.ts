import { api } from "@/state/api";

const MIN_GAP_MS = 30_000;
const last = new Map<typeof api, number>();

export function nudgeModelLists(send: typeof api = api, now = Date.now()): void {
  if (now - (last.get(send) ?? -Infinity) < MIN_GAP_MS) return;
  last.set(send, now);
  void send("/api/instances/refresh-models", { method: "POST", body: "{}", background: true }).catch(() => {});
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("online", () => nudgeModelLists());
