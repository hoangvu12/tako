import type { CheckInWake } from "../../../packages/shared/check-in.ts";
import { isOpenToDo, type ToDoItem } from "../../../packages/shared/to-do.ts";
import type { AppEventListing, ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import { EMAIL_SLUG } from "../../../packages/shared/email.ts";
import { isRecord } from "../../../packages/shared/json.ts";
import { pickAccount } from "../app-door/account.ts";
import type { AppRead, EventAsk, EventRead } from "../app-door/door.ts";
import type { EventMemory } from "../app-actions/runner-protocol.ts";
import { READ_APP_NAMES, READ_APPS, type ConnectedReads, type ReadApp, type ReadSession } from "../connected-reads.ts";
import type { AccountChoices } from "../connector-account-choice.ts";
import { listMessages, type MessageSummary } from "../email/client.ts";
import { emailAccess, type EmailBot } from "../email/host.ts";
import type { EmailService } from "../email/service.ts";
import type { BotRecord } from "../store.ts";
import type { EventMemories, SeenNews } from "./state.ts";

const DAY = 24 * 60 * 60_000;
/** Google Calendar API v3 refuses an `updatedMin` too far back with 410; it names no limit, reports say about 28 days. */
const CALENDAR_BACK_MS = 20 * DAY;
const STILL_OPEN_AFTER_DAYS = 7;
const EVENTS_PER_APP = 3;
const MAILS_PER_BOX = 10;
const APPS_AT_ONCE = 4;
const ASK_LIMIT_MS = 60_000;

export interface NewsDeps {
  chats(): Array<{ botId: string; name: string; at: number }>;
  toDo(): ToDoItem[];
  localTime(at: number): string;
  reads: ConnectedReads;
  accounts(): Promise<ConnectedAccount[]>;
  choices(): AccountChoices;
  read(input: AppRead): Promise<unknown>;
  events(app: string): AppEventListing[];
  eventInput(app: string, event: string): Promise<Record<string, unknown>>;
  runEvent(botId: string, ask: EventAsk, step: { step: "start" | "read"; memory: EventMemory }, signal: AbortSignal): Promise<EventRead>;
  appName(app: string): string;
  mailboxes(botId: string): Mailbox[];
}

export interface Mailbox { address: string; newest(): Promise<MessageSummary[]> }

export interface FoundNews { wokeBy: CheckInWake[]; seen: SeenNews; newApps: string[] }

export function lastWrittenOneOnOne(bots: readonly BotRecord[], isGroup: (threadId: string) => boolean): Array<{ botId: string; name: string; at: number }> {
  return bots.flatMap((bot) => {
    const at = Math.max(0, ...(bot.tasks ?? []).map((task) => (isGroup(task.threadId) ? 0 : task.askedAt ?? 0)));
    return at ? [{ botId: bot.id, name: bot.name, at }] : [];
  });
}

export function mailboxesOf(bot: EmailBot, { store, guard }: Pick<EmailService, "store" | "guard">): Mailbox[] {
  if (!emailAccess(bot, "EMAIL_LIST_MESSAGES").ok) return [];
  return store.list().map((account) => ({ address: account.address, newest: async () => (await listMessages(account, guard, { mailbox: "INBOX", limit: MAILS_PER_BOX })).messages }));
}

const daysLater = (day: string, days: number): string => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

function daysThatCame(item: ToDoItem, localNow: string): Array<{ key: string; wake: CheckInWake }> {
  const { id, name: text, due, checkAgain } = item, today = localNow.slice(0, 10);
  if (!isOpenToDo(item)) return [];
  return [
    ...(checkAgain && checkAgain <= (checkAgain.includes("T") ? localNow : today) ? [{ key: `again ${checkAgain} ${id}`, wake: { kind: "promise" as const, text, due: checkAgain.slice(0, 10), checkAgain } }] : []),
    ...(due && due <= today ? [{ key: `${due} ${id}`, wake: { kind: "promise" as const, text, due } }] : []),
    ...(due && daysLater(due, STILL_OPEN_AFTER_DAYS) <= today ? [{ key: `late ${due} ${id}`, wake: { kind: "promise" as const, text, due } }] : []),
  ];
}

const isDeclined = (attendees: unknown): boolean => Array.isArray(attendees) && attendees.some((one) => isRecord(one) && one.self === true && one.responseStatus === "declined");
const hasOthers = (attendees: unknown): boolean => Array.isArray(attendees) && attendees.some((one) => isRecord(one) && one.self !== true);

function meetingWake(event: Record<string, unknown>, since: number, at: number, until: number): CheckInWake[] {
  const time = (edge: unknown): number => (isRecord(edge) ? Date.parse(String(edge.dateTime)) : NaN), starts = time(event.start), ended = time(event.end);
  const isMeeting = event.status !== "cancelled" && (event.eventType ?? "default") === "default" && !isDeclined(event.attendees) && (hasOthers(event.attendees) || Boolean(event.location));
  const when = starts > at && starts <= until ? "soon" : ended > since && ended <= at ? "over" : null;
  if (!isMeeting || !when) return [];
  return [{ kind: "app", app: "googlecalendar", name: READ_APP_NAMES.googlecalendar, at: when === "soon" ? starts : ended, meeting: { title: String(event.summary ?? "Meeting"), when } }];
}

export function createNews(deps: NewsDeps) {
  const couldNotAsk = (what: string, error: unknown): void => console.warn(`check-in: ${what} could not be asked: ${error instanceof Error ? error.message : String(error)}`);

  async function readyToRead(botId: string, app: ReadApp): Promise<ReadSession | undefined> {
    const session = await deps.reads.open(botId), state = session.apps[app];
    if (state === "signed-out" || state === "home-offline" || state === "failed") throw new Error(state);
    return state === "ready" ? session : undefined;
  }

  async function gmail(botId: string, since: number): Promise<CheckInWake[]> {
    const session = await readyToRead(botId, "gmail");
    if (!session) return [];
    const [newest] = (await session.newMail({ since, seen: new Set(), limit: 5 })).emails.filter((email) => email.at > since);
    return newest ? [{ kind: "app", app: "gmail", name: READ_APP_NAMES.gmail, from: newest.from, at: newest.at }] : [];
  }

  async function calendar(botId: string, since: number, at: number, until: number): Promise<CheckInWake[]> {
    const app = "googlecalendar", name = READ_APP_NAMES[app];
    if (!await readyToRead(botId, app)) return [];
    const picked = pickAccount({ app: { id: app, label: name }, botId, accounts: await deps.accounts(), choices: deps.choices() });
    if (!picked.ok) return [];
    const asked = new URLSearchParams({ updatedMin: new Date(Math.max(since, at - CALENDAR_BACK_MS)).toISOString(), singleEvents: "true", maxResults: "50", fields: "items(updated,organizer(displayName,email,self))" });
    const near = new URLSearchParams({ timeMin: new Date(since).toISOString(), timeMax: new Date(until).toISOString(), singleEvents: "true", maxResults: "50", fields: "items(summary,status,eventType,location,start,end,attendees(self,responseStatus))" });
    const itemsOf = async (query: URLSearchParams): Promise<Record<string, unknown>[]> => {
      const answer = await deps.read({ botId, app, account: picked.account.id, action: "google_calendar_list_events", get: `/calendars/primary/events?${query}`, signal: AbortSignal.timeout(ASK_LIMIT_MS) });
      return isRecord(answer) && isRecord(answer.body) && Array.isArray(answer.body.items) ? answer.body.items.filter(isRecord) : [];
    };
    const [changed, around] = await Promise.all([itemsOf(asked), itemsOf(near)]), meetings = around.flatMap((event) => meetingWake(event, since, at, until));
    const newest = changed.map((item) => ({ changedAt: Date.parse(String(item.updated)), organizer: isRecord(item.organizer) ? item.organizer : {} }))
      .filter(({ changedAt }) => changedAt > since).sort((a, b) => b.changedAt - a.changedAt)[0];
    if (!newest) return meetings;
    const { displayName, email, self } = newest.organizer;
    const from = self === true ? undefined : displayName ?? email;
    return [{ kind: "app", app, name, ...(typeof from === "string" ? { from } : {}), at: newest.changedAt }, ...meetings];
  }

  async function connectedApps(botId: string): Promise<string[]> {
    const ready = (await deps.accounts()).filter((account) => !account.needsReconnect).map((account) => account.app);
    return [...new Set([...ready, ...(deps.mailboxes(botId).length ? [EMAIL_SLUG] : [])])];
  }

  async function email(mailbox: Mailbox, since: number): Promise<CheckInWake[]> {
    const newest = (await mailbox.newest()).map((message) => ({ from: message.from, at: Date.parse(message.date ?? "") }))
      .filter(({ at }) => at > since).sort((a, b) => b.at - a.at)[0];
    return newest ? [{ kind: "app", app: EMAIL_SLUG, name: "Email", ...(newest.from ? { from: newest.from } : {}), at: newest.at }] : [];
  }

  async function checkableEventsWithoutInput(app: string): Promise<string[]> {
    const checks = deps.events(app).filter((event) => event.way === "check"), found: string[] = [];
    for (const { name } of checks) {
      if (found.length === EVENTS_PER_APP) break;
      const input = await deps.eventInput(app, name);
      if (!Array.isArray(input.required) || !input.required.length) found.push(name);
    }
    return found;
  }

  async function oneApp(botId: string, app: string, memories: EventMemories, at: number): Promise<CheckInWake[]> {
    let news = false;
    for (const name of await checkableEventsWithoutInput(app)) {
      const key = `${app}/${name}` as const, known = memories[key];
      try {
        const step = known ? { step: "read" as const, memory: known } : { step: "start" as const, memory: {} };
        const answer = await deps.runEvent(botId, { app, name }, step, AbortSignal.timeout(ASK_LIMIT_MS));
        memories[key] = answer.memory;
        news ||= answer.items.length > 0;
      } catch (error) {
        couldNotAsk(key, error);
      }
    }
    return news ? [{ kind: "app", app, name: deps.appName(app), at }] : [];
  }

  async function newsFromAppsWithoutOwnReader(botId: string, before: EventMemories, at: number): Promise<{ wakes: CheckInWake[]; apps: EventMemories }> {
    const accounts = await deps.accounts().catch((error: unknown) => { couldNotAsk("the connected apps", error); return []; });
    const waiting = [...new Set(accounts.filter((account) => !account.needsReconnect).map((account) => account.app))].filter((app) => !(READ_APPS as readonly string[]).includes(app));
    const apps: EventMemories = { ...before }, wakes: CheckInWake[] = [];
    const next = async (): Promise<void> => {
      for (let app = waiting.shift(); app; app = waiting.shift()) {
        const asked = app;
        wakes.push(...await oneApp(botId, asked, apps, at).catch((error: unknown) => { couldNotAsk(asked, error); return []; }));
      }
    };
    await Promise.all(Array.from({ length: APPS_AT_ONCE }, next));
    return { wakes, apps };
  }

  const nameOf = (app: string): string => (app === EMAIL_SLUG ? "Email" : (READ_APP_NAMES as Partial<Record<string, string>>)[app] ?? deps.appName(app));
  const chatsSince = (since: number): CheckInWake[] => deps.chats().filter((chat) => chat.at > since).map((chat) => ({ kind: "chat", ...chat }));

  return {
    startingPoints: async (botId: string, at: number): Promise<EventMemories> => (await newsFromAppsWithoutOwnReader(botId, {}, at)).apps,

    chatsSince,

    async since(botId: string, seen: SeenNews, at: number, until: number): Promise<FoundNews> {
      const came = deps.toDo().map((item) => daysThatCame(item, deps.localTime(at)));
      const promises = came.flatMap((days) => days.filter(({ key }) => !seen.wokenPromiseKeys.includes(key)).slice(0, 1).map(({ wake }) => wake));
      const connected = await connectedApps(botId).catch((error: unknown) => { couldNotAsk("the connected apps", error); return seen.knownApps ?? []; });
      const newApps = connected.filter((app) => !seen.knownApps?.includes(app));
      const unansweredSince: Record<string, number> = {};
      const ask = async (source: string, newsSince: (since: number) => Promise<CheckInWake[]>): Promise<CheckInWake[]> => {
        const since = seen.unansweredSince[source] ?? seen.since;
        return newsSince(since).catch((error: unknown) => {
          couldNotAsk(source, error);
          unansweredSince[source] = since;
          return [];
        });
      };
      const [mails, meetings, others, ...ownMail] = await Promise.all([
        ask("gmail", (since) => gmail(botId, since)),
        ask("googlecalendar", (since) => calendar(botId, since, at, until)),
        newsFromAppsWithoutOwnReader(botId, seen.apps, at),
        ...deps.mailboxes(botId).map((mailbox) => ask(`mailbox/${mailbox.address}`, (since) => email(mailbox, since))),
      ]);
      const news = [...mails, ...meetings, ...ownMail.flat(), ...others.wakes], heardOf = new Set(news.flatMap((wake) => (wake.kind === "app" ? [wake.app] : [])));
      const justConnected = newApps.filter((app) => !heardOf.has(app)).map((app): CheckInWake => ({ kind: "app", app, name: nameOf(app), at }));
      return {
        wokeBy: [...chatsSince(seen.since), ...news, ...justConnected, ...promises], newApps: newApps.map(nameOf),
        seen: { since: at, unansweredSince, apps: others.apps, wokenPromiseKeys: came.flat().map(({ key }) => key), knownApps: [...new Set([...seen.knownApps ?? [], ...connected])] },
      };
    },
  };
}

export type News = ReturnType<typeof createNews>;
