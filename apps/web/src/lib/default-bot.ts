import { useSyncExternalStore } from "react";

import type { DefaultBotFields } from "../../../../packages/shared/default-bot";

export { DEFAULT_BOT_NAME } from "../../../../packages/shared/default-bot";

export function myDefaultBot<T extends DefaultBotFields>(bots: readonly T[]): T | undefined {
  return bots.find((bot) => bot.defaultBot);
}

type ChiefCandidate = DefaultBotFields & { id: string; chiefOfStaff?: boolean; hidden?: boolean };

export function chiefFor<T extends ChiefCandidate>(bots: readonly T[]): T | undefined {
  return bots.find((bot) => bot.chiefOfStaff && !bot.hidden);
}

export function chiefStepFits<T extends ChiefCandidate>(bots: readonly T[], tako: (T & { welcomed?: boolean }) | undefined): boolean {
  if (!tako || tako.welcomed || tako.hidden) return false;
  const chief = chiefFor(bots);
  return !chief || chief.id === tako.id;
}

let chiefStep = false;
const chiefStepListeners = new Set<() => void>();

export function useChiefStepOpen(): boolean {
  return useSyncExternalStore((listener) => {
    chiefStepListeners.add(listener);
    return () => chiefStepListeners.delete(listener);
  }, () => chiefStep, () => false);
}

export function createChiefPatch(tako: DefaultBotFields, chief: { id: string } | undefined): { welcomed: true; sidebarHidden?: false; chiefOfStaff?: true } {
  return { welcomed: true, ...(tako.sidebarHidden ? { sidebarHidden: false as const } : {}), ...(chief ? {} : { chiefOfStaff: true as const }) };
}

export type IntroChip = "ai" | "apps" | "import" | "phone";

export interface IntroFacts {
  aiReady: boolean;
  ownBots: number;
  appsConnected?: boolean;
  phoneApp?: boolean;
  importFound?: boolean;
}

export const INTRO_CHIPS = 3;

export function introChips(input: IntroFacts): IntroChip[] {
  const fresh = input.ownBots === 0;
  return [
    ...(input.aiReady ? [] : ["ai" as const]),
    ...(fresh && !input.appsConnected ? ["apps" as const] : []),
    ...(fresh && input.importFound ? ["import" as const] : []),
    ...(fresh && input.phoneApp ? ["phone" as const] : []),
  ];
}

export type IntroAsk = "inboxSummary" | "today" | "week" | "price" | "research";

const MAIL = new Set(["gmail", "outlook"]), CALENDAR = new Set(["googlecalendar", "outlook"]);

export function introAsks(apps: readonly string[]): IntroAsk[] {
  return [
    ...(apps.some((app) => MAIL.has(app)) ? ["inboxSummary" as const] : []),
    ...(apps.some((app) => CALENDAR.has(app)) ? ["today" as const] : []),
    "week" as const, "price" as const, "research" as const,
  ].slice(0, 3);
}

export function introAsksOffered(ai: "own" | "backup" | "none"): boolean {
  return ai !== "none";
}

let staged: string | null = null;

export function stageIntro(botId: string | null): void {
  staged = botId;
}

export function introStaged(botId: string): boolean {
  return staged === botId;
}
