import type { Pending } from "@/components/PendingApproval";
import type { Message } from "@/state/store";
import { yesSettles } from "../../../../packages/shared/typed-yes";
import { t } from "./i18n";

const asker = ({ from, inbox }: Message): string => JSON.stringify([inbox?.from.botId ?? from?.botId, inbox?.origin?.threadId]);

export function isAppRequest({ card }: Message): boolean {
  return Boolean(card?.appAction) && yesSettles(card) && !card?.outboundRequest && !card?.send;
}

export function allowAllCovers(shown: Pending, waiting: readonly Pending[]): Pending[] {
  if (!isAppRequest(shown.message)) return [];
  const covered = waiting.filter(({ message }) => isAppRequest(message) && asker(message) === asker(shown.message));
  return covered.length > 1 ? covered : [];
}

export function allowAllNames(covered: readonly Pending[]): string {
  const apps = new Set(covered.map(({ message }) => message.card?.appAction?.app));
  const [app] = apps;
  const count = covered.length;
  if (apps.size === 1 && app) return count === 2 ? t("approval.allowAll.bothOfApp", { app }) : t("approval.allowAll.allOfApp", { count, app });
  return count === 2 ? t("approval.allowAll.both") : t("approval.allowAll.all", { count });
}
