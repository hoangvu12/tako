import type { MobileConnectionRecord } from "../../../../../packages/shared/mobile-link";
import type { MobilePlatform } from "../platform";
import { askPlace } from "./ask-place";
import { createConnectionStore } from "./connections";
import { rememberOpenChat } from "../open-chat-restore";

export type Landing = "first-screen" | "workspace";

type Store = ReturnType<typeof createConnectionStore>;

async function revokeDevice(platform: MobilePlatform, record: MobileConnectionRecord, request: typeof fetch): Promise<void> {
  if (!record.deviceId) return;
  const answer = await askPlace(platform, record, `/api/mobile/devices/${encodeURIComponent(record.deviceId)}`, { method: "DELETE" }, request);
  await answer?.body?.cancel().catch(() => {});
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
