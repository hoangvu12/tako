import { useEffect, useState } from "react";

import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { savedHere } from "@/lib/saved";
import { sendSealed } from "@/lib/sealed-send";
import type { ModelProviderDef, Place, ProviderFieldId } from "../../../../../packages/shared/model-providers";
import type { SearchHit } from "../../../../../packages/shared/model-search";
import { snapshotArrays } from "../api";
import { useStore, type InstanceInfo } from "../store";
import { aiStatesOf } from "./ai-apps";
import { sendTo } from "./changes";
import type { Read } from "./read";
import { useAskedDevice, useRead, type Shown } from "./use-read";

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

const PATH = "/api/model-providers";
const SAVED_AS = "tako.modelDirectory.v1";

function savedBeforeTheRestart(): ProvidersAnswer | null {
  try {
    const value = JSON.parse(savedHere().getItem(SAVED_AS) ?? "null") as Partial<ProvidersAnswer> | null;
    return value && typeof value.place === "string" && value.catalog && typeof value.catalog === "object"
      && Array.isArray(value.providers) && Array.isArray(value.more) ? value as ProvidersAnswer : null;
  } catch { return null; }
}

function saveForTheNextStart(answer: ProvidersAnswer): void {
  try { savedHere().setItem(SAVED_AS, JSON.stringify(answer)); } catch {}
}

const A_LOCAL_MODEL_SERVER_STARTS_WITHOUT_AN_EVENT_MS = 60_000;
const companiesFor = (listed: readonly InstanceInfo[]): Read<ProvidersAnswer> => ({
  path: PATH,
  due: { on: ["config", "settings"], afterMs: A_LOCAL_MODEL_SERVER_STARTS_WITHOUT_AN_EVENT_MS },
  answer: (body) => snapshotArrays(body as ProvidersAnswer, "providers", "more"),
  workedOutFrom: aiStatesOf(listed),
});

export function useModelCompanies(isWanted = true): Shown<ProvidersAnswer> {
  const { state } = useStore();
  const isHere = useAskedDevice() === THIS_DEVICE;
  const [saved] = useState(savedBeforeTheRestart);
  const shown = useRead(isWanted ? companiesFor(state.instances) : null);
  const { value } = shown;
  useEffect(() => { if (isHere && value) saveForTheNextStart(value); }, [isHere, value]);
  return { ...shown, value: value ?? (isHere ? saved : null) };
}

const TYPING_PAUSE_MS = 180;
const hitsFor = (query: string): Read<SearchHit[]> => ({
  path: `${PATH}/search?q=${encodeURIComponent(query)}`,
  due: { on: ["config"] },
  answer: (body) => {
    const { hits } = (body ?? {}) as { hits?: SearchHit[] };
    return Array.isArray(hits) ? hits : [];
  },
  neverRemembered: true,
});

export function useModelSearch(query: string, isWanted = true): SearchHit[] | null {
  const typed = isWanted ? query.trim() : "";
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const { value, failed } = useRead(typed && typed === settled ? hitsFor(typed) : null);
  return typed && !failed ? value : [];
}

export type ListAnswer = ({ ok: true; models: string[]; source: "provider" | "catalog" } | { ok: false; reason: "rejected" | "unreachable" | "unexpected"; status?: number })
  & { result?: string; model?: string; suggestedModel?: string };

const filledIn = (fields: ProviderFields): ProviderFields =>
  Object.fromEntries(Object.entries(fields).map(([id, value]) => [id, value?.trim() ?? ""]).filter(([, value]) => value));

/** Security: a key is always sealed for that server before it leaves the app. */
export function useProviderActions(provider: string) {
  const device = useAskedDevice();
  const post = <Reply>(path: string, key: string, body: object) => sendSealed("model-provider", [provider], { key: key.trim() },
    (sealed) => sendTo<Reply>(device, { path: `${PATH}/${path}`, method: "POST", body: { provider, ...body, ...(sealed ? { sealed } : {}) } }), apiOf(device));
  return {
    listModels: (fields: ProviderFields, key: string) => post<ListAnswer>("models", key, { fields: filledIn(fields) }),
    connect: (fields: ProviderFields, key: string, displayName?: string) =>
      post<{ instances: InstanceInfo[] }>("connect", key, { fields: filledIn(fields), ...(displayName ? { displayName } : {}) }),
  };
}
