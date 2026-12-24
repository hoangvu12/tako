import { canReach, reachRefusal, resolveTeammate, type RosterMember } from "./peer-roster.ts";
import type { Routine, RoutineRun, RoutineRunTrigger } from "./routines.ts";

export interface CrossReadTurn {
  owned: boolean;
  guest: boolean;
  depth: number;
  handedOff: boolean;
  routineRun: boolean;
  outsideDriven: boolean;
  personStarted: boolean;
  ownScheduledRun: boolean;
}

export function isOwnScheduledRun({ run, turnTrigger, routine, ownerDriven, madeBetweenBots }: {
  run: Pick<RoutineRun, "triggerSource" | "checkKey" | "againOf"> | null;
  turnTrigger: RoutineRunTrigger | undefined;
  routine: Pick<Routine, "id" | "changedFromOutside"> | undefined;
  ownerDriven: boolean;
  madeBetweenBots: boolean;
}): boolean {
  return ownerDriven && !madeBetweenBots && routine !== undefined && !routine.changedFromOutside && turnTrigger === "schedule"
    && run?.triggerSource === "schedule" && run.checkKey === undefined && run.againOf === undefined;
}

export const CROSS_READ_REFUSALS = {
  off: "The person turned reading other bots' chats off for you (\"Can read other bots' chats\" in your settings). Ask that bot with coordinate_bots consult true.",
  turn: "Another bot's chats are read only for the person's own message in their one-on-one chat with you or a scheduled run of their routine, never from a run started by hand, by a check or by an outside event, or from work another bot handed you.",
  self: "That is you: leave bot out to search your own conversations.",
} as const;

export function crossReadRefusal(input: { enabled: boolean; turn: CrossReadTurn; self: boolean }): string | null {
  if (input.self) return CROSS_READ_REFUSALS.self;
  if (!input.enabled) return CROSS_READ_REFUSALS.off;
  const { turn } = input;
  if (!turn.owned || turn.guest || turn.depth > 0 || turn.handedOff || turn.outsideDriven || !(turn.routineRun ? turn.ownScheduledRun : turn.personStarted)) return CROSS_READ_REFUSALS.turn;
  return null;
}

/** The bot a session_search `bot` names, with the chats this turn may read of it; null when it names none. */
export function crossReadTarget<T extends RosterMember & { readsOtherChats?: boolean }>(raw: string | null, from: T, deps: {
  bots: readonly T[]; bot(id: string): T | undefined; turn: CrossReadTurn;
  /** A chat this reader may see: on a dusk cloud, not one a guest drove. */
  readable(threadId: string): boolean;
  threads(bot: T): string[];
}): { bot: T; threads: string[] } | { status: number; error: string } | null {
  const wanted = raw?.trim();
  if (!wanted) return null;
  const found = resolveTeammate(deps.bots, from, wanted), target = "id" in found ? deps.bot(found.id) : undefined;
  const refusal = crossReadRefusal({ enabled: from.readsOtherChats !== false, self: target?.id === from.id || wanted === from.id || wanted.replace(/^@/, "").toLowerCase() === from.name.toLowerCase(), turn: deps.turn });
  if (refusal) return { status: 403, error: refusal };
  if (!target) return { status: 404, error: "error" in found ? found.error : "no such bot" };
  if (!canReach(from, target)) return { status: 403, error: reachRefusal(from, target) ?? "that bot cannot be reached" };
  return { bot: target, threads: deps.threads(target).filter(deps.readable) };
}
