import { useSyncExternalStore } from "react";
import { RUN_COMMAND_TOOL } from "../../../../packages/shared/ask-first";
import { cardKind } from "../../../../packages/shared/kinds-of";
import type { RuleList } from "../../../../packages/shared/permission-rules";
import { outboundApp, outboundCalls } from "@/lib/approval-summary";
import { api, type OptionCardData } from "@/state/store";
import { t } from "./i18n";

export function isStepCard(card: OptionCardData | undefined): card is OptionCardData {
  if (!card || card.requestType !== "permission" || !card.tool) return false;
  return !(card.script || card.scriptList || card.settingsChange || card.computer || card.purchase || card.outboundRequest?.purchase || card.waits || card.email || card.messageReview
    || card.skillRequest || card.routineRequest || card.profileRequest || card.modelRequest || card.mcpRequest || card.teamSetupRequest || card.webhookRequest);
}

export function allowTitle(card: OptionCardData, name: string): string {
  const kind = cardKind(card);
  const app = card.appAction?.app ?? (card.outboundRequest ? outboundApp(outboundCalls(card)) ?? card.outboundRequest.app : null);
  if (app) {
    const shares = Boolean(card.appAction?.share) || /share|public_access|invite/iu.test(card.tool ?? "");
    if (kind === "app-delete") return t("permCard.title.delete", { name, app });
    if (kind === "app-change") return t(shares ? "permCard.title.share" : "permCard.title.change", { name, app });
    if (kind === "app-send" || kind === "message" || card.outboundRequest) return t(shares ? "permCard.title.share" : "permCard.title.send", { name, app });
    return t("permCard.title.use", { name, app });
  }
  if (card.tool === RUN_COMMAND_TOOL) return t("permCard.title.commandOn", { name, device: card.title });
  if (kind === "command" || kind === "remote-command") return t("permCard.title.command", { name });
  if (kind === "file-change") return t("permCard.title.file", { name });
  return t("permCard.title.other", { name });
}

const alwaysPicked = new Set<string>();
const watchers = new Set<() => void>();

export function pickAlways(requestId: string, picked: boolean): void {
  if (picked) alwaysPicked.add(requestId);
  else alwaysPicked.delete(requestId);
  for (const watch of watchers) watch();
}

export function useAlwaysPicked(requestId: string): boolean {
  const picked = () => alwaysPicked.has(requestId);
  return useSyncExternalStore((watch) => {
    watchers.add(watch);
    return () => { watchers.delete(watch); };
  }, picked, picked);
}

export const saveCardRule = (threadId: string, requestId: string, save: boolean): Promise<unknown> =>
  api(`/api/threads/${threadId}/card-rule`, { method: "POST", body: JSON.stringify({ requestId, save }) });

const editing = { rule: null as { list: RuleList; rule: string } | null };

export function ruleToEdit(take: boolean): { list: RuleList; rule: string } | null {
  const { rule } = editing;
  if (take) editing.rule = null;
  return rule;
}

export function editRuleNext(rule: string): void {
  editing.rule = { list: "neverAsk", rule };
}
