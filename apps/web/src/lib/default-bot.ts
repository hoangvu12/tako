import { useSyncExternalStore } from "react";

import type { DefaultBotFields } from "../../../../packages/shared/default-bot";

export { DEFAULT_BOT_NAME } from "../../../../packages/shared/default-bot";

export function myDefaultBot<T extends DefaultBotFields>(bots: readonly T[]): T | undefined {
  return bots.find((bot) => bot.defaultBot);
}

type ChiefCandidate = DefaultBotFields & { id: string; chiefOfStaff?: boolean; hidden?: boolean };

/** The Chief of Staff, if one is there to see. */
export function chiefFor<T extends ChiefCandidate>(bots: readonly T[]): T | undefined {
  return bots.find((bot) => bot.chiefOfStaff && !bot.hidden);
}

/** The first run shows its Chief step only for a Dusk not yet introduced, where no other bot is the Chief;
 * otherwise the first run ends in the chat. */
export function chiefStepFits<T extends ChiefCandidate>(bots: readonly T[], maus: (T & { welcomed?: boolean }) | undefined): boolean {
  if (!maus || maus.welcomed || maus.hidden) return false;
  const chief = chiefFor(bots);
  return !chief || chief.id === maus.id;
}

let chiefStep = false;
const chiefStepListeners = new Set<() => void>();

export function useChiefStepOpen(): boolean {
  return useSyncExternalStore((listener) => {
    chiefStepListeners.add(listener);
    return () => chiefStepListeners.delete(listener);
  }, () => chiefStep, () => false);
}

/** What Create saves on Dusk: seen, in the sidebar, and the Chief only where there is none, so a Chief someone
 * already has is never replaced. */
export function createChiefPatch(maus: DefaultBotFields, chief: { id: string } | undefined): { welcomed: true; sidebarHidden?: false; chiefOfStaff?: true } {
  return { welcomed: true, ...(maus.sidebarHidden ? { sidebarHidden: false as const } : {}), ...(chief ? {} : { chiefOfStaff: true as const }) };
}

export type IntroChip = "ai" | "apps" | "import" | "phone";

export interface IntroFacts {
  aiReady: boolean;
  ownBots: number;
  /** Known to have a connected app or a paired phone; unknown counts as not yet. */
  appsConnected?: boolean;
  /** The phone app is offered (phoneAppEnabled); without it there is no phone chip. */
  phoneApp?: boolean;
  /** This computer has skills or MCP servers from another AI tool to bring in. */
  importFound?: boolean;
}

/** At most this many chips under Dusk's look around: a step done or tapped leaves, and the next takes its place. */
export const INTRO_CHIPS = 3;

/** The chips under Dusk's look around (Simple mode), in order, before the cap: what is still missing, and on a place
 * with bots of the person's own only an AI. Adding a bot lives on the sidebar's +. */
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

/** The three first jobs on Dusk's starter card, each one real job one bot can finish in the first chat: a connected inbox
 * or calendar first, then jobs that need nothing connected. */
export function introAsks(apps: readonly string[]): IntroAsk[] {
  return [
    ...(apps.some((app) => MAIL.has(app)) ? ["inboxSummary" as const] : []),
    ...(apps.some((app) => CALENDAR.has(app)) ? ["today" as const] : []),
    "week" as const, "price" as const, "research" as const,
  ].slice(0, 3);
}

/** The first jobs show while any AI answers, OpenCode's free backup included (most new people start on it); none while
 * the bot has no AI to send them to. */
export function introAsksOffered(ai: "own" | "backup" | "none"): boolean {
  return ai !== "none";
}

let welcoming: string | null = null;
const welcomingListeners = new Set<() => void>();

/** The Dusk being introduced (its first-launch card, or the first run's Chief screen): kept out of the sidebar and
 * its chat says nothing yet, until it lands. */
export function setWelcomingBot(id: string | null): void {
  if (welcoming === id) return;
  welcoming = id;
  for (const listener of welcomingListeners) listener();
}

export function useWelcomingBot(): string | null {
  return useSyncExternalStore((listener) => {
    welcomingListeners.add(listener);
    return () => welcomingListeners.delete(listener);
  }, () => welcoming, () => null);
}

let staged: string | null = null;

/** The bot whose first messages arrive one at a time, as a first run lands in its chat; null once they have. */
export function stageIntro(botId: string | null): void {
  staged = botId;
}

export function introStaged(botId: string): boolean {
  return staged === botId;
}
