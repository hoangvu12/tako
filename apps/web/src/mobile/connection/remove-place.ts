import type { MobileConnectionRecord } from "../../../../../packages/shared/mobile-link";
import type { MobilePlatform } from "../platform";
import { createConnectionStore } from "./connections";
import { rememberOpenChat } from "../open-chat-restore";

export type Landing = "first-screen" | "workspace";

const REVOKE_MS = 5_000;

type Store = ReturnType<typeof createConnectionStore>;

function httpOrigins(record: MobileConnectionRecord): string[] {
  const origins = [record.origin, ...(record.via ?? []).map((route) => (route.kind === "https" || route.kind === "companion" ? route.url : undefined))];
  return [...new Set(origins.filter((origin): origin is string => Boolean(origin)))];
}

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
    } catch {}
  }
}

async function landAfterRemoval(store: Store): Promise<Landing> {
  if (await store.active()) return "workspace";
  const left = [...await store.list()].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  for (const record of left) {
    try { await store.setActive(record.id); return "workspace"; } catch {}
  }
  return "first-screen";
}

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
