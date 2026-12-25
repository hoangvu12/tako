import type { ConnectorCardData } from "../../../../packages/shared/connector-card";
import type { DefaultBotFields } from "../../../../packages/shared/default-bot";
import { onBotRow } from "../../../../packages/shared/wire";

export const PINNED_SECTION_ID = "builtin:pinned";
export const BOTS_SECTION_ID = "builtin:bots";
const USER_SECTION_PREFIX = "section:";

export type SidebarSectionId = string;
export type SectionDropPlace = "before" | "after";
export type SidebarDensityMode = "comfortable" | "icons";

export type SidebarBot = DefaultBotFields & {
  id: string;
  chiefOfStaff?: boolean;
  section?: string;
  pinned?: boolean;
  hidden?: boolean;
};

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function userSectionId(name: string): SidebarSectionId {
  return `${USER_SECTION_PREFIX}${name}`;
}

export function userSectionName(id: SidebarSectionId): string | null {
  if (!id.startsWith(USER_SECTION_PREFIX)) return null;
  return id.slice(USER_SECTION_PREFIX.length);
}

export function sidebarSectionLabel(id: SidebarSectionId): string {
  if (id === PINNED_SECTION_ID) return "Pinned";
  if (id === BOTS_SECTION_ID) return "Bots";
  return userSectionName(id) ?? id;
}

export type SidebarConnectorPreviewKey = "connectors.card.connected" | "connectors.card.waiting" | "connectors.card.connectSecurely";

export function sidebarConnectorPreview(
  connector: Pick<ConnectorCardData, "label" | "status" | "dismissed">,
  say: (key: SidebarConnectorPreviewKey) => string,
): string {
  if (connector.dismissed) return connector.label;
  const key: SidebarConnectorPreviewKey = connector.status === "connected"
    ? "connectors.card.connected"
    : connector.status === "authorizing" ? "connectors.card.waiting" : "connectors.card.connectSecurely";
  return `${connector.label} · ${say(key)}`;
}

export function sidebarLayoutInteractive(density: SidebarDensityMode, query: string): boolean {
  return density !== "icons" && query.trim().length === 0;
}

export function sidebarSectionCollapsed(
  id: SidebarSectionId,
  collapsedIds: SidebarSectionId[],
  density: SidebarDensityMode,
  query: string,
): boolean {
  return sidebarLayoutInteractive(density, query) && collapsedIds.includes(id);
}

export function pinnedCircleThreadListVisible(
  circles: boolean,
  density: SidebarDensityMode,
  pinnedCount: number,
): boolean {
  return circles && density !== "icons" && pinnedCount > 0;
}

export function partitionSidebarBots<T extends SidebarBot>(
  bots: T[],
) {
  const visible = bots.filter((bot) => !bot.hidden && !bot.sidebarHidden);
  const pinnedBots = visible.filter((bot) => Boolean(bot.pinned));
  const pinnedIds = new Set(pinnedBots.map((bot) => bot.id));
  const unsectionedChief = visible.find((bot) => bot.chiefOfStaff && !bot.section && !pinnedIds.has(bot.id)) ?? null;
  const sectionChiefs = visible.filter((bot) => bot.chiefOfStaff && Boolean(bot.section) && !pinnedIds.has(bot.id));
  const sectionedBots = visible.filter(
    (bot) => !bot.chiefOfStaff && Boolean(bot.section) && !pinnedIds.has(bot.id),
  );
  const unsectionedBots = visible.filter(
    (bot) => !bot.chiefOfStaff && !bot.section && !pinnedIds.has(bot.id),
  );
  return { unsectionedChief, pinnedBots, sectionChiefs, sectionedBots, unsectionedBots };
}

export function withPrimaryTile<T extends SidebarBot>(parts: ReturnType<typeof partitionSidebarBots<T>>, defaultBotId: string | undefined) {
  const primary = parts.unsectionedChief
    ?? parts.pinnedBots.find((bot) => bot.chiefOfStaff && !bot.section)
    ?? [...parts.pinnedBots, ...parts.unsectionedBots].find((bot) => bot.id === defaultBotId)
    ?? null;
  if (!primary) return { ...parts, primary };
  const others = (bots: T[]) => bots.filter((bot) => bot.id !== primary.id);
  return { ...parts, primary, unsectionedChief: null, pinnedBots: others(parts.pinnedBots), unsectionedBots: others(parts.unsectionedBots) };
}

/** Bots that are working or waiting on the person move to the top of their own list (pinned, main, each department),
 * keeping the person's order among them; the rest follow in that same order. Only how the list is shown changes. */
export function activeBotsFirst<T>(parts: { pinnedBots: T[]; sectionedBots: T[]; unsectionedBots: T[] }, active: (bot: T) => boolean) {
  const first = (bots: T[]) => {
    const flags = bots.map(active);
    return [...bots.filter((_, index) => flags[index]), ...bots.filter((_, index) => !flags[index])];
  };
  return { pinnedBots: first(parts.pinnedBots), sectionedBots: first(parts.sectionedBots), unsectionedBots: first(parts.unsectionedBots) };
}

type ActivityTask = { createdAt?: number; updatedAt?: number; lastThreadOrderAt?: number; routineRunId?: string; background?: true; archivedAt?: number; chatGroup?: unknown };

/** When a bot last had something new in a conversation the person sees: what moves a thread to the top, else its last
 * change, else when it began. */
export function botActivityAt(bot: { tasks?: readonly ActivityTask[]; createdAt?: number }): number {
  let latest = 0;
  for (const task of bot.tasks ?? []) {
    if (!onBotRow(task) || task.archivedAt !== undefined) continue;
    latest = Math.max(latest, task.lastThreadOrderAt ?? task.updatedAt ?? task.createdAt ?? 0);
  }
  return latest || bot.createdAt || 0;
}

/** Bots with something for the person (unread, or waiting on them) first, then the most recently active; ties keep the
 * order they came in. */
export function byRecentActivity<T>(bots: readonly T[], attention: (bot: T) => boolean, at: (bot: T) => number): T[] {
  const keyed = bots.map((bot, index) => ({ bot, index, attention: attention(bot), at: at(bot) }));
  keyed.sort((a, b) => Number(b.attention) - Number(a.attention) || b.at - a.at || a.index - b.index);
  return keyed.map((entry) => entry.bot);
}

export function orderedSidebarSections(
  present: SidebarSectionId[],
  savedOrder: SidebarSectionId[],
): SidebarSectionId[] {
  const visible = unique(present);
  const visibleSet = new Set(visible);
  const result = unique(savedOrder).filter((id) => visibleSet.has(id));
  if (result.length === 0) return visible;

  for (const id of visible) {
    if (result.includes(id)) continue;
    const naturalIndex = visible.indexOf(id);
    const naturalPredecessors = visible.slice(0, naturalIndex).reverse();
    const naturalSuccessors = visible.slice(naturalIndex + 1);
    const predecessor = naturalPredecessors.find((candidate) => result.includes(candidate));
    const successor = naturalSuccessors.find((candidate) => result.includes(candidate));
    const predecessorIndex = predecessor ? result.indexOf(predecessor) : -1;
    const successorIndex = successor ? result.indexOf(successor) : -1;

    if (predecessorIndex >= 0 && (successorIndex < 0 || predecessorIndex < successorIndex)) {
      result.splice(predecessorIndex + 1, 0, id);
    } else if (successorIndex >= 0) {
      result.splice(successorIndex, 0, id);
    } else {
      result.push(id);
    }
  }
  return result;
}

export const SIMPLE_FIRST_SECTION_IDS: readonly SidebarSectionId[] = [PINNED_SECTION_ID];

/** After the departments, as grok puts its Unassigned. */
export const SIMPLE_LAST_SECTION_IDS: readonly SidebarSectionId[] = [BOTS_SECTION_ID];

export function simpleSidebarSections(ids: SidebarSectionId[]): SidebarSectionId[] {
  const builtin = [...SIMPLE_FIRST_SECTION_IDS, ...SIMPLE_LAST_SECTION_IDS];
  return [
    ...SIMPLE_FIRST_SECTION_IDS.filter((id) => ids.includes(id)),
    ...ids.filter((id) => !builtin.includes(id)),
    ...SIMPLE_LAST_SECTION_IDS.filter((id) => ids.includes(id)),
  ];
}

export function simpleOrderedSections(ordered: SidebarSectionId[], simpleSaved: SidebarSectionId[]): SidebarSectionId[] {
  return orderedSidebarSections(simpleSidebarSections(ordered), simpleSaved);
}

export function collapsedSidebarSections(present: SidebarSectionId[], savedOrder: SidebarSectionId[], simpleSaved: SidebarSectionId[]): SidebarSectionId[] {
  const groups = simpleOrderedSections(orderedSidebarSections(present.filter((id) => id !== PINNED_SECTION_ID), savedOrder), simpleSaved);
  return present.includes(PINNED_SECTION_ID) ? [PINNED_SECTION_ID, ...groups] : groups;
}

export function mainBotLeads(ids: SidebarSectionId[], { belowPinned }: { belowPinned: boolean }): SidebarSectionId[] {
  const pinnedOnTop = belowPinned && ids.includes(PINNED_SECTION_ID);
  const rest = ids.filter((id) => id !== BOTS_SECTION_ID && !(pinnedOnTop && id === PINNED_SECTION_ID));
  return [...(pinnedOnTop ? [PINNED_SECTION_ID] : []), BOTS_SECTION_ID, ...rest];
}

export function moveSection(
  ids: SidebarSectionId[],
  id: SidebarSectionId,
  direction: -1 | 1,
): SidebarSectionId[] {
  const index = ids.indexOf(id);
  const destination = index + direction;
  if (index < 0 || destination < 0 || destination >= ids.length) return ids;
  const result = [...ids];
  const [moved] = result.splice(index, 1);
  result.splice(destination, 0, moved!);
  return result;
}

export function placeSection(
  ids: SidebarSectionId[],
  fromId: SidebarSectionId,
  targetId: SidebarSectionId,
  place: SectionDropPlace,
): SidebarSectionId[] {
  if (fromId === targetId || !ids.includes(fromId) || !ids.includes(targetId)) return ids;
  const result = ids.filter((id) => id !== fromId);
  let destination = result.indexOf(targetId);
  if (place === "after") destination += 1;
  result.splice(destination, 0, fromId);
  return result;
}

export function mergeSectionOrder(
  savedOrder: SidebarSectionId[],
  visibleOrder: SidebarSectionId[],
): SidebarSectionId[] {
  const saved = unique(savedOrder);
  const result = unique(visibleOrder);
  const included = new Set(result);

  for (let savedIndex = 0; savedIndex < saved.length; savedIndex += 1) {
    const id = saved[savedIndex]!;
    if (included.has(id)) continue;
    let destination = result.length;
    let foundPredecessor = false;
    for (let previous = savedIndex - 1; previous >= 0; previous -= 1) {
      const previousPosition = result.indexOf(saved[previous]!);
      if (previousPosition >= 0) {
        destination = previousPosition + 1;
        foundPredecessor = true;
        break;
      }
    }
    if (!foundPredecessor) {
      for (let next = savedIndex + 1; next < saved.length; next += 1) {
        const nextPosition = result.indexOf(saved[next]!);
        if (nextPosition >= 0) {
          destination = nextPosition;
          break;
        }
      }
    }
    result.splice(destination, 0, id);
    included.add(id);
  }
  return result;
}

export function sameSectionOrder(a: SidebarSectionId[], b: SidebarSectionId[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}
