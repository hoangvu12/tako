import type { MobileConnectionRecord } from "../../../../../packages/shared/mobile-link";
import type { MobilePlatform } from "../platform";

const ANSWER_MS = 5_000;

function httpsOrigins(record: MobileConnectionRecord): string[] {
  const origins = [record.origin, ...(record.via ?? []).map((route) => route.url)];
  return [...new Set(origins.filter((origin): origin is string => origin?.startsWith("https:") === true))];
}

/** Security: this phone's session token for a place is sent over https only. */
export async function askPlace(platform: MobilePlatform, record: MobileConnectionRecord, path: string, init: { method: string; body?: string }, request: typeof fetch = globalThis.fetch): Promise<Response | null> {
  const token = await platform.secrets.get(record.sessionRef).catch(() => null);
  if (!token) return null;
  for (const origin of httpsOrigins(record)) {
    try {
      const response = await request(`${origin}${path}`, {
        ...init, headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
        credentials: "omit", redirect: "error", signal: AbortSignal.timeout(ANSWER_MS),
      });
      if (response.ok || response.status === 401 || response.status === 404) return response;
      await response.body?.cancel();
    } catch {}
  }
  return null;
}
