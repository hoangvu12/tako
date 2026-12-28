// Security: secrets are write-only; GET /api/config returns configured flags and, for admins, the last four characters.
import { api, type ConfigStatus, type InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import { useDeviceApi } from "@/lib/other-device";
import { putConfig, sendSealed } from "@/lib/sealed-send";
import type { KeyTarget, TestableProvider } from "./key-catalog";
import type { KeyCheckAnswer } from "./key-check-view";

export function saveKey(target: KeyTarget, value: string, firstKey: boolean, request = api): Promise<ConfigStatus> {
  return putConfig(target.patch(value, firstKey), request);
}

export function looksLikeKey(value: string): boolean {
  return value.length > 0 && !/\s/.test(value);
}

export function cleanKey(text: string): string {
  const trimmed = text.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  const quoted = /^(["'`])(.*)\1$/s.exec(trimmed);
  return (quoted ? quoted[2]! : trimmed).trim();
}

export function tregVerdict(result: { ok?: unknown; balanceUsd?: unknown; message?: unknown }): string {
  if (result.ok !== true) return typeof result.message === "string" && result.message ? result.message : t("keys.testUnexpected", { status: "?" });
  const balance = typeof result.balanceUsd === "number" ? ` ${t("keys.treg.balance", { balance: `$${result.balanceUsd.toFixed(2)}` })}` : "";
  return `${t("keys.treg.working")}${balance}`;
}

export interface KeyCheck { ok: boolean; text: string; answer: KeyCheckAnswer }

/** Tests the saved key, or `draft`'s key before it is saved (sealed for this server, never kept). */
export async function checkKey(provider: TestableProvider, draft?: { key: string; url?: string; model?: string }, request = api): Promise<KeyCheck> {
  const extra = { ...(draft?.url ? { url: draft.url } : {}), ...(draft?.model ? { model: draft.model } : {}) };
  const answer = draft?.key
    ? await sendSealed("key.test", [provider], { key: draft.key }, (sealed) =>
      request("/api/keys/test", { method: "POST", body: JSON.stringify({ provider, ...extra, ...(sealed ? { sealed } : {}) }) }), request)
    : await request("/api/keys/test", { method: "POST", body: JSON.stringify({ provider, ...extra }) });
  if (answer.check === "treg") return { ok: answer.ok === true, text: tregVerdict(answer), answer };
  if (!answer.ok) {
    const text = answer.reason === "rejected" ? t("keys.testRejected")
      : answer.reason === "unreachable" ? t("keys.testUnreachable")
        : answer.reason === "address" ? t("keys.testAddress")
        : t("keys.testUnexpected", { status: String(answer.status ?? "?") });
    return { ok: false, text, answer };
  }
  const outcome = answer.check === "authentication"
    ? answer.freeTier === true ? `${t("keys.testAuthenticated")}\n${t("keys.testFreeTier")}` : t("keys.testAuthenticated")
    : answer.models?.length ? t("keys.testCatalog", { models: answer.models.join(", ") }) : t("keys.testCatalogNoModels");
  return { ok: true, text: `${t("keys.testSaved")} ${outcome}`, answer };
}

export function useServerKeyCheck(): (draft: { key: string; url: string; model?: string }) => Promise<KeyCheck> {
  const request = useDeviceApi();
  return (draft) => checkKey("openaiCompat", draft, request);
}

export function changeConnectionKey(instanceId: string, key: string, { saveKeyAnyway }: { saveKeyAnyway: boolean }, request = api): Promise<{ instances: InstanceInfo[]; keyCheck?: KeyCheckAnswer }> {
  return sendSealed("instance.key", [instanceId], { key }, (sealed) =>
    request(`/api/instances/${encodeURIComponent(instanceId)}`, { method: "PATCH", body: JSON.stringify({ sealed, ...(saveKeyAnyway ? { saveKeyAnyway } : {}) }) }), request);
}
