// The renderer's side of /api/model-providers: what the server the window is connected to can connect, a search over
// every model, and connecting a provider there. A key is always sealed for that server before it leaves the app.
import { useEffect, useState } from "react";

import type { ModelProviderDef, Place, ProviderFieldId } from "../../../../packages/shared/model-providers";
import type { SearchHit } from "../../../../packages/shared/model-search";
import type { api } from "@/state/api";
import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useDeviceApi, useOtherDevice } from "@/lib/other-device";
import { sendSealed } from "@/lib/sealed-send";
import { t } from "@/lib/i18n";
import { savedHere } from "@/lib/saved";

export type ProviderInfo = Omit<ModelProviderDef, "hosts" | "instances" | "driverKinds" | "words"> & {
  offered: boolean;
  reason?: "not-running";
  modelCount: number;
  connected: string[];
};

export interface ProvidersAnswer {
  place: Place;
  catalog: { origin: string; updatedAt: string; providers: number; models: number };
  providers: ProviderInfo[];
  more: Array<{ id: string; label: string; modelCount: number }>;
}

export type ProviderFields = Partial<Record<ProviderFieldId, string>>;

const PROVIDERS_KEY = "dusk.modelDirectory.v1";

function storedProviders(): ProvidersAnswer | null {
  try {
    const value = JSON.parse(savedHere().getItem(PROVIDERS_KEY) ?? "null") as Partial<ProvidersAnswer> | null;
    return value && typeof value.place === "string" && value.catalog && typeof value.catalog === "object"
      && Array.isArray(value.providers) && Array.isArray(value.more) ? value as ProvidersAnswer : null;
  } catch { return null; }
}

// the last answer, this device's kept across restarts, shown at once when the directory opens while a fresh one loads behind it
const lastProviders = new Map([[THIS_DEVICE, storedProviders()]]);
const loadedNow = new Set<string>();
const loadingProviders = new Map<string, Promise<ProvidersAnswer>>();

/** One request at a time, kept for the next open. */
export function loadProviders(device = THIS_DEVICE): Promise<ProvidersAnswer> {
  const loading = loadingProviders.get(device) ?? apiOf(device)<ProvidersAnswer>("/api/model-providers").then((answer) => {
    lastProviders.set(device, answer);
    loadedNow.add(device);
    if (device === THIS_DEVICE) try { savedHere().setItem(PROVIDERS_KEY, JSON.stringify(answer)); } catch {}
    return answer;
  }).finally(() => { loadingProviders.delete(device); });
  loadingProviders.set(device, loading);
  return loading;
}

/** Starts loading the directory before it is opened (Settings opening, "More providers"), so it shows with no wait. */
export function prefetchProviders(): void {
  if (!loadedNow.has(THIS_DEVICE)) loadProviders().catch(() => undefined);
}

export function useProviders(again: readonly unknown[]): { answer: ProvidersAnswer | null; failed: boolean } {
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const [answer, setAnswer] = useState(() => lastProviders.get(device) ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    loadProviders(device).then((next) => { if (live) setAnswer(next); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [device, ...again]);
  return { answer, failed };
}

const searchEverywhere = (request: typeof api, query: string, signal: AbortSignal) =>
  request<{ hits: SearchHit[] }>(`/api/model-providers/search?q=${encodeURIComponent(query)}`, { signal });

const sealedPost = <T>(request: typeof api, path: string, provider: string, key: string, body: Record<string, unknown>) =>
  sendSealed("model-provider", [provider], { key: key.trim() }, (sealed) =>
    request<T>(path, { method: "POST", body: JSON.stringify({ provider, ...body, ...(sealed ? { sealed } : {}) }) }), request);

/** `result`: what one 1-token reply said about the key, with the model it used and one to use instead. */
export type ListAnswer = ({ ok: true; models: string[]; source: "provider" | "catalog" } | { ok: false; reason: "rejected" | "unreachable" | "unexpected"; status?: number })
  & { result?: string; model?: string; suggestedModel?: string };

export function listModels(request: typeof api, provider: string, fields: ProviderFields, key: string): Promise<ListAnswer> {
  return sealedPost<ListAnswer>(request, "/api/model-providers/models", provider, key, { fields: cleanFields(fields) });
}

export function connectProvider(request: typeof api, provider: string, fields: ProviderFields, key: string, models: string[], displayName?: string): Promise<{ instanceId: string; displayName?: string; instances: unknown }> {
  return sealedPost(request, "/api/model-providers/connect", provider, key, { fields: cleanFields(fields), ...(models.length ? { models } : {}), ...(displayName ? { displayName } : {}) });
}

function cleanFields(fields: ProviderFields): ProviderFields {
  return Object.fromEntries(Object.entries(fields).map(([id, value]) => [id, value?.trim() ?? ""]).filter(([, value]) => value));
}

export function placeLine(place: Place): string {
  return t(place === "server" ? "models.place.server" : "models.place.computer");
}

/** The search's hits for `query`, after a short pause in typing; null while a search is on its way. */
export function useModelSearch(query: string, enabled = true): SearchHit[] | null {
  const [hits, setHits] = useState<SearchHit[] | null>([]);
  const request = useDeviceApi();
  const trimmed = query.trim();
  useEffect(() => {
    if (!enabled || !trimmed) { setHits([]); return; }
    setHits(null);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchEverywhere(request, trimmed, controller.signal).then((answer) => setHits(Array.isArray(answer?.hits) ? answer.hits : []), () => { if (!controller.signal.aborted) setHits([]); });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request, trimmed, enabled]);
  return hits;
}
