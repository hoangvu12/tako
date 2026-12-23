// Whose turn may use the desktop owner's Mac. The owner is whoever works at this machine or holds an admin session;
// a bot's ask counts only as this turn's own request, and only while the work it carries came from the user; a routine's
// run and its reports are the owner's only while the owner wrote it and nobody else has changed it since; a webhook's
// payload and an outside event's run stay someone else's words.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { createCloudRoutineAuthors, ownerTurnRefusal, type CloudOwnerTurn } from "../cloud-owner-turns.ts";
import { personKey } from "../person-key.ts";
import type { LoopbackTrust, RequestAuth } from "../request-auth.ts";
import type { Routine } from "../routines.ts";
import type { SessionRegistry } from "../sessions.ts";
import type { Store } from "../store.ts";

type Line = CloudOwnerTurn["thread"][number];
/** The lines as the store keeps them: what they say about where their words came from, beyond the owner test's fields. */
export type DesktopLine = Line & {
  kind?: string;
  webhookPost?: boolean;
  /** An external interface (the Slack worker) relayed it: nobody typed it at this machine or in one of its sessions. */
  relayed?: boolean;
  automation?: { routineId?: string };
  routineRun?: { routineId?: string };
};
export type DesktopTurn = Omit<CloudOwnerTurn, "thread"> & { thread: readonly DesktopLine[] };

export interface DesktopOwnerDeps {
  /** Person keys of the live admin sessions: the owner's own paired devices. */
  adminPersons(): ReadonlySet<string>;
  /** The harness's record says this turn's work came from the user, not handed on from a webhook or another outside run. */
  originIsUser(): boolean;
  /** The owner wrote this routine (at this machine or from an admin session) and nobody else has changed it since. */
  ownerWrote(routineId: string): boolean;
}

/** A person no owner test accepts: a bot's ask outside the user's work, a relayed line, a worker's answer, or a session
 * answer with no recorded person. Never a session's person key, which is a hash. */
export const NOT_THE_OWNER = "not-the-owner";

/** One desktop owner exists only where one person uses this server: never where sign-in lets several people in (each
 * admin would reach every admin's Mac), and never where a request from this machine is a service, not the owner. */
export function oneDesktopOwner(server: { sharedMembership: boolean; loopbackTrust: LoopbackTrust }): boolean {
  return !server.sharedMembership && server.loopbackTrust !== "service";
}

/** Routines written before this desktop kept authorship records have none, so the owner's own brief or reminder would
 * count as someone else's words in every conversation it reports into. On the first start with records, where one person
 * uses this server and no other person holds a session here, those routines can only be the owner's: record them once.
 * The record is kept even when there is nothing to adopt, so a routine added later is never adopted by a later start. */
export function adoptExistingRoutines<R extends { id: string }>(input: {
  recordsExisted: boolean; offered: boolean; otherPeople: boolean; routines: readonly R[];
  record(routine: R): void; persist(): void;
}): number {
  if (input.recordsExisted || !input.offered || input.otherPeople) return 0;
  for (const routine of input.routines) input.record(routine);
  input.persist();
  return input.routines.length;
}

/** The routine a report or run card speaks for; an outside event's run names its trigger, which is no routine. */
const routineOf = (line: DesktopLine): string | undefined =>
  line.automation?.routineId ?? (line.kind === "routine.run" ? line.routineRun?.routineId : undefined);

export function desktopOwnerTurn(base: DesktopTurn, deps: DesktopOwnerDeps): CloudOwnerTurn {
  let admins: ReadonlySet<string> | undefined;
  const ownerPerson = (person: string | undefined) => person === undefined || (admins ??= deps.adminPersons()).has(person);
  // A bot's ask names no person, so only the work's origin can vouch for it, and only for this turn's own request: an
  // earlier ask in the conversation may have carried another chain's work, which nothing recorded.
  const vouched = deps.originIsUser() ? base.request?.messageId : undefined;
  // A relayed line names no person either, and nobody here vouches for it.
  const thread = base.thread.map((line) =>
    (line.role === "user" && (line.relayed === true || (line.peerAsk && line.id !== vouched)) ? { ...line, peerAsk: undefined, sender: { id: NOT_THE_OWNER } } : line));
  return {
    ...base,
    thread,
    ownerPerson,
    cardAnswerer: (card) => {
      const by = card.answeredBy;
      if (!by) return base.cardAnswerer(card);
      if (by.kind === "loopback") return undefined;
      return by.kind === "session" && by.person ? by.person : NOT_THE_OWNER;
    },
    // Off a Cloud the work a conversation was opened with is vouched for by its origin, as a bot's ask is, not by who opened it.
    botOpened: false,
    reportsFromOthers: base.thread.some((line) => {
      if (line.webhookPost === true) return true;
      const routine = routineOf(line);
      return routine !== undefined && !deps.ownerWrote(routine);
    }),
    // Written comes from the harness's record of who wrote the routine (apps/server/index.ts). Started: a schedule or a restart
    // starts it on its writer's behalf; by hand, only the owner's own start counts; a webhook never.
    routineRun: () => {
      const run = base.routineRun();
      return run && { ...run, ownerStarted: run.triggerSource === "manual" ? run.ownerStarted : run.triggerSource !== "webhook" };
    },
  };
}

type Turn = { botId: string; threadId: string; generation: string };

export function createDesktopOwner(deps: {
  dataDir: string;
  offered(): boolean;
  store: Pick<Store, "messagesFor">;
  sessions: Pick<SessionRegistry, "list">;
  routines(): { listRoutines(): Routine[] } | null;
  ownerOrAdmin(auth: RequestAuth): boolean;
  cloudOwnerTurn(turn: Turn): CloudOwnerTurn;
  originIsUser(turn: Turn): boolean;
}) {
  const file = join(deps.dataDir, "owner-routines.json");
  const recordsExisted = existsSync(file);
  const routineAuthors = createCloudRoutineAuthors(file);
  return {
    routineAuthors,
    ownsTurn(turn: Turn): boolean {
      if (!deps.offered()) return false;
      return ownerTurnRefusal(desktopOwnerTurn({ ...deps.cloudOwnerTurn(turn), thread: deps.store.messagesFor(turn.threadId) }, {
        adminPersons: () => new Set(deps.sessions.list().filter((session) => session.scopes.includes("admin")).map((session) => personKey(session))),
        originIsUser: () => deps.originIsUser(turn),
        ownerWrote: (id) => {
          const routine = deps.routines()?.listRoutines().find((candidate) => candidate.id === id);
          return Boolean(routine && routineAuthors.authored(routine.id, routine));
        },
      })) === null;
    },
    adoptRoutines() {
      adoptExistingRoutines({
        recordsExisted, offered: deps.offered(),
        otherPeople: deps.sessions.list().some((session) => !session.scopes.includes("admin")),
        routines: deps.routines()?.listRoutines() ?? [],
        record: (routine) => routineAuthors.record(routine.id, routine), persist: () => routineAuthors.persist(),
      });
    },
    routineEdited(auth: RequestAuth, routine: Routine, ownersAgain: boolean) {
      if (!deps.ownerOrAdmin(auth)) routineAuthors.forget(routine.id);
      else if (ownersAgain) routineAuthors.record(routine.id, routine);
    },
  };
}
