import { configSecrets, type CardSealKey, type SealedCardSecret, type SealPurpose } from "../../../../packages/shared/saved-secrets.ts";
import type { ConfigStatus } from "@/state/config-status";
import { api, ApiError } from "@/state/api";
import { t } from "@/lib/i18n";
import { sealValues, SealTrustError, trustSealKey } from "@/lib/card-seal";
import { currentSealPin, pinSealsTo, type ServerIdentityPin } from "@/lib/seal-pin";

const sealKeys = new Map<typeof api, Promise<CardSealKey>>();

function sealKey(request: typeof api): Promise<CardSealKey> {
  const key = sealKeys.get(request) ?? request<{ sealKey: CardSealKey }>("/api/seal-key").then((answer) => answer.sealKey);
  sealKeys.set(request, key);
  key.catch(() => { sealKeys.delete(request); });
  return key;
}

function sealFor(pin: ServerIdentityPin | null): void {
  pinSealsTo(pin);
  sealKeys.delete(api);
}

export const sealForPlace = (pin: ServerIdentityPin): void => sealFor(pin);
export const sealForPageServer = (): void => sealFor(null);

export async function saveServerIdentityIfMissing(): Promise<void> {
  const pin = currentSealPin();
  if (!pin || await pin.read() !== null) return;
  const { sealKey: key } = await api<{ sealKey: CardSealKey }>("/api/seal-key");
  if (pin === currentSealPin()) await trustSealKey(key, pin);
}

const goesToPairedServer = (request: typeof api): boolean => request === api;

export const sealPinOf = (request: typeof api): ServerIdentityPin | null => goesToPairedServer(request) ? currentSealPin() : null;

const offeredKey = (error: unknown): CardSealKey | undefined => {
  const offered = error instanceof ApiError ? error.body?.sealKey : undefined;
  return offered && typeof offered === "object" ? offered as CardSealKey : undefined;
};

/** Sends `values` sealed for the server `request` reaches, for this purpose and target only, through `send`; nothing to seal sends none.
 * A server that restarted since its key was fetched answers with its new one, and this seals once more for that. */
export async function sendSealed<T>(
  purpose: SealPurpose,
  target: readonly string[],
  values: Record<string, string>,
  send: (sealed: SealedCardSecret | null) => Promise<T>,
  request: typeof api = api,
): Promise<T> {
  const named = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ""));
  if (!Object.keys(named).length) return send(null);
  const pin = sealPinOf(request);
  try {
    const key = await sealKey(request);
    try {
      return await send(await sealValues(named, key, purpose, target, pin));
    } catch (error) {
      const fresh = offeredKey(error);
      if (!fresh || fresh.keyId === key.keyId) throw error;
      sealKeys.set(request, Promise.resolve(fresh));
      return await send(await sealValues(named, fresh, purpose, target, pin));
    }
  } catch (error) {
    if (error instanceof SealTrustError) throw new SealTrustError(t("seal.untrusted"));
    throw error;
  }
}

/** PUT /api/config with every API key in it sealed (packages/shared/saved-secrets.ts CONFIG_SECRET_PATHS); "" removes a key. */
export async function putConfig(patch: Record<string, unknown>, request: typeof api = api): Promise<ConfigStatus> {
  const secrets = configSecrets(patch);
  if (!secrets.size) return request<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify(patch) });
  const paths = [...secrets.keys()].sort();
  const rest = withoutPaths(patch, paths);
  return sendSealed("config", paths, Object.fromEntries(secrets), (sealed) =>
    request<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ ...rest, sealed, sealedPaths: paths }) }), request);
}

function withoutPaths(patch: Record<string, unknown>, paths: readonly string[]): Record<string, unknown> {
  const copy = structuredClone(patch);
  for (const path of paths) {
    const parts = path.split(".");
    const parent = parts.slice(0, -1).reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], copy) as Record<string, unknown> | undefined;
    if (parent) delete parent[parts.at(-1)!];
  }
  return copy;
}
