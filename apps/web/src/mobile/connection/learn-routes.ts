import { BACKGROUND_HEADERS } from "@/lib/cloud-power";
import { mobileTransports, type MobileConnectionRecord, type MobileRoutesResponse, type MobileTransport } from "../../../../../packages/shared/mobile-link";
import type { PhoneTransport } from "../transport/transport";

/** a pairing's routes as saved, an older pairing's one address included */
const savedRoutes = (record: Pick<MobileConnectionRecord, "via" | "origin" | "transport">): MobileTransport[] => record.via ? mobileTransports(record.via) : (record.origin ? [record.transport === "companion"
  ? { kind: "companion", url: record.origin, net: "lan", priority: 0 }
  : { kind: "https", url: record.origin }] : []);

export function mergedRoutes(record: Pick<MobileConnectionRecord, "via" | "origin" | "transport">, now: MobileRoutesResponse, working: PhoneTransport): MobileTransport[] | null {
  const saved = savedRoutes(record);
  const companion = now.companion ?? saved.filter((route) => route.kind === "companion");
  const fresh = mobileTransports([...now.https, ...companion]);
  const kept = working.kind === "bearer" ? saved.find((route) => route.url === working.origin) : undefined;
  const merged = kept && !fresh.some((route) => route.url === kept.url) ? [kept, ...fresh] : fresh;
  return JSON.stringify(merged) === JSON.stringify(record.via ?? saved) ? null : merged;
}

export async function learnRoutes(record: MobileConnectionRecord, working: PhoneTransport & { asleep?: true },
  save: (id: string, via: MobileTransport[]) => Promise<void>, ask: typeof fetch = fetch): Promise<void> {
  if (working.asleep || working.kind === "same-origin") return;
  try {
    const response = await ask("/api/mobile/routes", { headers: BACKGROUND_HEADERS, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) { await response.body?.cancel().catch(() => {}); return; }
    const answer = await response.json() as Partial<MobileRoutesResponse>;
    if (!Array.isArray(answer.https) || !(answer.companion === null || Array.isArray(answer.companion))) return;
    const via = mergedRoutes(record, { https: answer.https, companion: answer.companion }, working);
    if (via) await save(record.id, via);
  } catch { /* the saved routes stay */ }
}
