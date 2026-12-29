import { botShowsUnread } from "@/lib/bot-unread";
import { rankPinnedCircles } from "@/lib/pinned-circle-order";
import { activeBotsFirst, BOTS_SECTION_ID, botActivityAt, byRecentActivity, mainBotLeads, partitionSidebarBots, PINNED_SECTION_ID, userSectionId } from "@/lib/sidebar-layout";
import { visibleMessages, type AppState, type Bot } from "@/state/store";
import { mainBotOf } from "../../../../../../packages/shared/check-in";
import type { WireProject } from "../../../../../../packages/shared/projects";
import { sidebarBotStatus } from "./SidebarBotActivity";
import { botMatches } from "./sidebar-preview";

export const NEW_DEPARTMENT = "\u0000new";

export type SidebarShape = "wide" | "rail" | "phone";

interface Asked {
  query: string;
  byRecent: boolean;
  pinnedOrder: readonly string[];
  projects?: readonly WireProject[];
}

export interface OrderAsked extends Asked {
  shape: SidebarShape;
  needsYouApart: boolean;
  joiningNewSection: string | null;
}

export interface OrderedSection {
  id: string;
  chiefs: readonly string[];
  bots: readonly string[];
  allNeedYou: boolean;
}

export interface SidebarOrder {
  mainBot: string | null;
  mainBotAlone: boolean;
  matching: readonly string[];
  isEmpty: boolean;
  hero: string | null;
  needsYou: readonly string[];
  sections: readonly OrderedSection[];
  recency: readonly string[] | null;
}

type OrderedFrom = Pick<AppState, "bots" | "sections" | "config" | "instances" | "pendingQueued">;

const idsOf = (bots: readonly Bot[]) => bots.map((bot) => bot.id);

function matchingBots(state: OrderedFrom, query: string, projects: readonly WireProject[] = []): Bot[] {
  return state.bots.filter((bot) => !bot.hidden && (!query || botMatches(bot, visibleMessages(bot), state.instances, query, projects)));
}

const isWaiting = (state: OrderedFrom) => (bot: Bot) => sidebarBotStatus(bot, state.pendingQueued).waiting;
const wantsPerson = (state: OrderedFrom) => (bot: Bot) => botShowsUnread(bot) || isWaiting(state)(bot);
const isActive = (state: OrderedFrom) => (bot: Bot) => isWaiting(state)(bot) || sidebarBotStatus(bot, state.pendingQueued).working;

export function pinnedBotIds(state: OrderedFrom, asked: Asked): string[] {
  const { pinnedBots } = partitionSidebarBots(matchingBots(state, asked.query.trim().toLowerCase(), asked.projects));
  const ordered = asked.byRecent
    ? byRecentActivity(pinnedBots, wantsPerson(state), botActivityAt)
    : activeBotsFirst({ pinnedBots, sectionedBots: [], unsectionedBots: [] }, isActive(state)).pinnedBots;
  return idsOf(rankPinnedCircles(ordered, asked.pinnedOrder));
}

export function sidebarOrder(state: OrderedFrom, asked: OrderAsked): SidebarOrder {
  const { shape, byRecent, joiningNewSection } = asked;
  const query = asked.query.trim().toLowerCase();
  const recentFirst = (bots: Bot[]) => (byRecent ? byRecentActivity(bots, wantsPerson(state), botActivityAt) : bots);

  const matching = matchingBots(state, query, asked.projects).map((bot) => (bot.id === joiningNewSection ? { ...bot, section: NEW_DEPARTMENT } : bot));
  const { pinnedBots, unsectionedChief, unsectionedBots, sectionChiefs, sectionedBots } = partitionSidebarBots(matching);
  const hero = shape === "phone" ? unsectionedChief : null;
  const unsectioned = unsectionedChief && !hero ? [unsectionedChief, ...unsectionedBots] : unsectionedBots;
  const loose = recentFirst(unsectioned), grouped = recentFirst(sectionedBots);

  const mainBot = mainBotOf(state.bots, state.config?.mainBotId)?.id ?? null;
  const needsYou = asked.needsYouApart && !query
    ? idsOf([...sectionChiefs, ...grouped, ...loose].filter((bot) => bot.id !== mainBot && wantsPerson(state)(bot)).sort((a, b) => botActivityAt(b) - botActivityAt(a)))
    : [];
  const section = (id: string, chiefs: Bot[], bots: Bot[]): OrderedSection => {
    const here = (list: Bot[]) => idsOf(list).filter((botId) => !needsYou.includes(botId));
    const chiefsHere = here(chiefs), botsHere = here(bots);
    return { id, chiefs: chiefsHere, bots: botsHere, allNeedYou: chiefs.length + bots.length > 0 && chiefsHere.length + botsHere.length === 0 };
  };
  const names = new Set([
    ...(state.sections ?? []).filter((name) => name.toLowerCase().includes(query)),
    ...(joiningNewSection ? [NEW_DEPARTMENT] : []),
    ...grouped.map((bot) => bot.section!),
    ...sectionChiefs.map((bot) => bot.section!),
  ]);

  return {
    mainBot,
    mainBotAlone: loose.length === 1 && loose[0]!.id === mainBot,
    matching: idsOf(matching),
    isEmpty: !hero && pinnedBots.length + sectionChiefs.length + grouped.length + loose.length === 0,
    hero: hero?.id ?? null,
    needsYou,
    sections: [
      ...(shape !== "wide" && pinnedBots.length ? [{ id: PINNED_SECTION_ID, chiefs: [], bots: pinnedBotIds(state, asked), allNeedYou: false }] : []),
      ...(loose.length ? [section(BOTS_SECTION_ID, [], loose)] : []),
      ...[...names].map((name) => section(userSectionId(name), sectionChiefs.filter((bot) => bot.section === name), grouped.filter((bot) => bot.section === name))),
    ],
    recency: byRecent ? idsOf(recentFirst([...unsectioned, ...sectionedBots])) : null,
  };
}

export function sectionsInPlace({ mainBotAlone }: Pick<SidebarOrder, "mainBotAlone">, sectionIds: string[], rail: boolean) {
  const shownIds = mainBotAlone ? mainBotLeads(sectionIds, { belowPinned: rail }) : sectionIds;
  const leadingAt = rail && shownIds[0] === PINNED_SECTION_ID ? 1 : 0;
  const isHeadless = (id: string, index: number) => id === BOTS_SECTION_ID && index === leadingAt;
  const firstGroup = shownIds.findIndex((id, index) => id !== PINNED_SECTION_ID && !isHeadless(id, index));
  return { shownIds, isHeadless, needsYouAt: firstGroup < 0 ? shownIds.length : firstGroup };
}
