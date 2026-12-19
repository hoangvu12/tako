import type { MobileConnectionRecord } from "../../../shared/mobile-link";
import type { MobilePlatform } from "../platform";
import { createConnectionStore } from "./connections";
import { rememberOpenChat } from "../open-chat-restore";

/** where the app opens after a removal: the first screen, or a place the phone still links */
export type Landing = "first-screen" | "workspace";

const REVOKE_MS = 5_000;

type Store = ReturnType<typeof createConnectionStore>;

function httpOrigins(record: MobileConnectionRecord): string[] {
  const origins = [record.origin, ...(record.via ?? []).map((route) => (route.kind === "https" || route.kind === "companion" ? route.url : undefined))];
  return [...new Set(origins.filter((origin): origin is string => Boolean(origin)))];
}

/** asks the place to forget this phone (its session and push token with it); a place that can't be reached keeps the
 * device until its owner removes it there */
async function revokeDevice(platform: MobilePlatform, record: MobileConnectionRecord, request: typeof fetch): Promise<void> {
  const token = await platform.secrets.get(record.sessionRef).catch(() => null);
  if (!token || !record.deviceId) return;
  for (const origin of httpOrigins(record)) {
    if (!origin.startsWith("https:")) continue;
    try {
      const response = await request(`${origin}/api/mobile/devices/${encodeURIComponent(record.deviceId)}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${token}` }, credentials: "omit", redirect: "error", signal: AbortSignal.timeout(REVOKE_MS),
      });
      await response.body?.cancel().catch(() => {});
      if (response.ok || response.status === 401 || response.status === 404) return;
    } catch { /* the next route, or keep it */ }
  }
}

/** With the shown place gone, the most recently used place left takes over; none left is the first screen. */
async function landAfterRemoval(store: Store): Promise<Landing> {
  if (await store.active()) return "workspace";
  const left = [...await store.list()].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  for (const record of left) {
    try { await store.setActive(record.id); return "workspace"; } catch { /* its token is gone: the next one */ }
  }
  return "first-screen";
}

/** "Remove this computer": the phone's pairing with one place ends, there and here. */
export async function removePlace(platform: MobilePlatform, id: string, request: typeof fetch = globalThis.fetch): Promise<Landing> {
  const store = createConnectionStore(platform);
  const wasActive = (await store.active())?.record.id === id;
  const record = (await store.list()).find((entry) => entry.id === id);
  if (record) {
    await revokeDevice(platform, record, request);
    await store.remove(record.id);
  }
  if (wasActive) rememberOpenChat(null);
  return landAfterRemoval(store);
}
