import { pickAccount } from "./app-door/account.ts";
import { AppReadError, type AppRead } from "./app-door/door.ts";
import type { ConnectedAccount } from "../../packages/shared/connected-apps.ts";
import { isDirectLink, type AccountChoices } from "./connector-account-choice.ts";
import { HomeOffline } from "./home/vault.ts";

export const READ_APPS = ["gmail", "googlecalendar"] as const;
export type ReadApp = (typeof READ_APPS)[number];
export const READ_APP_NAMES: Record<ReadApp, string> = { gmail: "Gmail", googlecalendar: "Google Calendar" };

export interface CalendarEvent {
  id: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  status: "confirmed" | "tentative" | "cancelled";
  selfDeclined: boolean;
  attendees: Array<{ email: string; name?: string; self: boolean; organizer: boolean; response?: string }>;
  seriesId?: string;
  joinUrl?: string;
  location?: string;
  description?: string;
  calendarId?: string;
  ownedCalendar?: boolean;
  iCalUID?: string;
  originalStart?: number;
  organizer?: string;
}

export interface EmailHeader {
  id: string;
  threadId: string;
  at: number;
  from: string;
  subject: string;
  preview: string;
}

export interface ThreadMessage {
  id: string;
  at: number;
  /** The sender's lower-case address, or "" when the answer named none. */
  from: string;
}

/** Why a connected app could not be read: `pick-account` means the person has to say which of several accounts to use. */
export type ReadTrouble = "signed-out" | "home-offline" | "pick-account" | "failed";
export type ReadState = "ready" | "not-connected" | "not-allowed" | ReadTrouble;

export class SourceError extends Error {
  readonly app: ReadApp;
  readonly why: ReadTrouble;
  /** The app says the thing asked for doesn't exist. */
  readonly gone: boolean;
  constructor(app: ReadApp, why: ReadTrouble, message: string, gone = false) {
    super(message);
    this.app = app;
    this.why = why;
    this.gone = gone;
    this.name = "SourceError";
  }
}

/** Each read, with the app's own reading action that shows the person the same data: a bot that may not run it may not read this way. */
const READS = {
  inbox: { app: "gmail", action: "gmail_search_email" },
  message: { app: "gmail", action: "gmail_search_email" },
  thread: { app: "gmail", action: "gmail_get_thread" },
  profile: { app: "gmail", action: "gmail_get_profile" },
  calendars: { app: "googlecalendar", action: "google_calendar_list_calendars" },
  events: { app: "googlecalendar", action: "google_calendar_list_events" },
} as const satisfies Record<string, { app: ReadApp; action: string }>;
type Read = (typeof READS)[keyof typeof READS];
const MAIN_READ: Record<ReadApp, Read> = { gmail: READS.inbox, googlecalendar: READS.events };

const AT_ONCE = 4;
const CALENDAR_NAME_MAX = 80;
const PREVIEW_MAX = 300;
const LISTED_MAILS = 500;
const ADDRESS = /^[\w.+][\w.+-]*@[\w-]+(?:\.[\w-]+)+$/;
const PRIMARY_CALENDAR = { id: "primary", name: "primary", primary: true, owned: true, read: true } as const;
const EVENT_FIELDS = "items(id,status,summary,description,location,start,end,originalStartTime,recurringEventId,iCalUID,organizer/email,attendees(email,displayName,self,organizer,resource,responseStatus),hangoutLink,conferenceData/entryPoints(entryPointType,uri))";
const CALENDAR_FIELDS = "items(id,summary,primary,accessRole,selected,hidden)";
const THREAD_FIELDS = "messages(id,internalDate,payload/headers)";

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const flat = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const pathTo = (parts: readonly string[], query: ReadonlyArray<readonly [string, string]> = []): string =>
  `/${parts.map(encodeURIComponent).join("/")}${query.length ? `?${query.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("&")}` : ""}`;

async function inParallel<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = await run(items[index]!);
      } catch (error) {
        next = items.length;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const listIn = (data: unknown, key: string): unknown[] | null => {
  const list = record(data)?.[key];
  return Array.isArray(list) ? list : null;
};

function headerValue(item: Record<string, unknown>, name: string): string | undefined {
  const headers = record(item.payload)?.headers;
  const value = (Array.isArray(headers) ? headers : []).map(record).find((header) => typeof header?.name === "string" && header.name.toLowerCase() === name)?.value;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function sentAt(item: Record<string, unknown>): number {
  const at = typeof item.internalDate === "string" ? Number(item.internalDate) : Number.NaN;
  return Number.isFinite(at) ? at : 0;
}

function oneLine(value: unknown, max: number): string {
  return Array.from(flat(typeof value === "string" ? value.replace(/[^\P{C}\s]/gu, "") : "")).slice(0, max).join("").trim();
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'" };
/** Gmail API v1 escapes HTML characters in a message's snippet. */
const snippetText = (value: unknown): string => flat(value).replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]!);

function addressIn(sender: string): string {
  const candidate = (/<([^<>\s]+)>/.exec(sender)?.[1] ?? sender).trim().toLowerCase();
  return ADDRESS.test(candidate) ? candidate : "";
}

function calendarEvent(raw: unknown, calendar: { id: string; owned: boolean }): CalendarEvent | null {
  const item = record(raw);
  if (!item || typeof item.id !== "string" || !item.id) return null;
  const start = record(item.start);
  const end = record(item.end);
  const allDay = typeof start?.date === "string" && typeof start?.dateTime !== "string";
  const startMs = Date.parse(String(start?.dateTime ?? start?.date ?? ""));
  if (!Number.isFinite(startMs)) return null;
  const endMs = Date.parse(String(end?.dateTime ?? end?.date ?? ""));
  const attendees = (Array.isArray(item.attendees) ? item.attendees : []).flatMap((rawAttendee) => {
    const attendee = record(rawAttendee);
    if (!attendee || typeof attendee.email !== "string" || attendee.resource === true) return [];
    return [{
      email: attendee.email.trim().toLowerCase(),
      ...(typeof attendee.displayName === "string" && attendee.displayName.trim() ? { name: flat(attendee.displayName) } : {}),
      self: attendee.self === true,
      organizer: attendee.organizer === true,
      ...(typeof attendee.responseStatus === "string" ? { response: attendee.responseStatus } : {}),
    }];
  });
  const video = (Array.isArray(record(item.conferenceData)?.entryPoints) ? record(item.conferenceData)!.entryPoints as unknown[] : [])
    .map(record).find((entry) => entry?.entryPointType === "video" && typeof entry.uri === "string")?.uri;
  const location = typeof item.location === "string" && item.location.trim() ? item.location.trim() : undefined;
  const original = record(item.originalStartTime);
  const originalStart = Date.parse(String(original?.dateTime ?? original?.date ?? ""));
  const organizer = record(item.organizer)?.email;
  const joinUrl = [item.hangoutLink, video, location].find((value): value is string => typeof value === "string" && /^https:\/\/\S+$/i.test(value.trim()));
  return {
    id: item.id,
    title: flat(item.summary) || "Untitled meeting",
    start: startMs,
    end: Number.isFinite(endMs) ? endMs : startMs,
    allDay,
    status: item.status === "cancelled" || item.status === "tentative" ? item.status : "confirmed",
    selfDeclined: attendees.some((attendee) => attendee.self && attendee.response === "declined"),
    attendees,
    ...(typeof item.recurringEventId === "string" ? { seriesId: item.recurringEventId } : {}),
    ...(joinUrl ? { joinUrl: joinUrl.trim() } : {}),
    ...(location ? { location } : {}),
    ...(typeof item.description === "string" && item.description.trim() ? { description: item.description } : {}),
    calendarId: calendar.id,
    ownedCalendar: calendar.owned,
    ...(typeof item.iCalUID === "string" && item.iCalUID ? { iCalUID: item.iCalUID } : {}),
    ...(Number.isFinite(originalStart) ? { originalStart } : {}),
    ...(typeof organizer === "string" && organizer.trim() ? { organizer: organizer.trim().toLowerCase() } : {}),
  };
}

export function eventsFromData(data: unknown, calendar: { id: string; owned: boolean }): CalendarEvent[] {
  const list = listIn(data, "items");
  if (!list) throw new Error("the calendar answer had no event list");
  let cancelledDropped = 0;
  const events = list.flatMap((raw) => {
    const event = calendarEvent(raw, calendar);
    if (!event && record(raw)?.status === "cancelled") cancelledDropped += 1;
    return event ? [event] : [];
  });
  if (list.length > cancelledDropped && events.length === 0) throw new Error("none of the calendar events could be read");
  return events;
}

const idOf = (item: Record<string, unknown> | undefined): string | undefined => (typeof item?.id === "string" && item.id ? item.id : undefined);

export function messageIdsFromData(data: unknown): { ids: string[]; more: boolean } {
  const body = record(data);
  const list = listIn(data, "messages");
  // Gmail API v1 leaves `messages` out when nothing matches; `resultSizeEstimate` is always there.
  if (!list && (body?.messages !== undefined || typeof body?.resultSizeEstimate !== "number")) throw new Error("the Gmail answer had no message list");
  const ids = (list ?? []).flatMap((raw) => idOf(record(raw)) ?? []);
  if (list?.length && !ids.length) throw new Error("none of the Gmail messages could be read");
  return { ids, more: typeof body?.nextPageToken === "string" && body.nextPageToken !== "" };
}

export function messageFromData(data: unknown): EmailHeader {
  const item = record(data);
  const id = idOf(item);
  if (!item || !id || !Array.isArray(record(item.payload)?.headers)) throw new Error("the Gmail message could not be read");
  return {
    id,
    threadId: typeof item.threadId === "string" && item.threadId ? item.threadId : id,
    at: sentAt(item),
    from: flat(headerValue(item, "from")),
    subject: flat(headerValue(item, "subject")),
    preview: snippetText(item.snippet).slice(0, PREVIEW_MAX),
  };
}

export function threadFromData(data: unknown): ThreadMessage[] {
  const list = listIn(data, "messages");
  if (!list) throw new Error("the Gmail thread had no message list");
  const messages = list.flatMap((raw): ThreadMessage[] => {
    const item = record(raw);
    const id = idOf(item);
    return item && id ? [{ id, at: sentAt(item), from: addressIn(flat(headerValue(item, "from"))) }] : [];
  });
  if (list.length > 0 && messages.length === 0) throw new Error("none of the thread's messages could be read");
  return messages;
}

export function profileFromData(data: unknown): string {
  const address = record(data)?.emailAddress;
  const normalised = typeof address === "string" ? address.trim().toLowerCase() : "";
  if (!ADDRESS.test(normalised)) throw new Error("the Gmail profile had no address");
  return normalised;
}

// Google Calendar's access role for a calendar shared as free/busy only: its events carry no details to read.
const FREE_BUSY_ONLY = "freeBusyReader";

export function calendarsFromData(data: unknown): Array<{ id: string; name: string; primary: boolean; owned: boolean; read: boolean }> {
  const list = listIn(data, "items");
  if (!list) throw new Error("the answer had no calendar list");
  const calendars = list.flatMap((raw) => {
    const item = record(raw);
    if (!item || typeof item.id !== "string" || !item.id) return [];
    const primary = item.primary === true;
    return [{
      id: item.id, name: oneLine(item.summary, CALENDAR_NAME_MAX) || item.id, primary,
      owned: primary || item.accessRole === "owner", read: primary || (item.selected === true && item.hidden !== true && item.accessRole !== FREE_BUSY_ONLY),
    }];
  });
  if (list.length > 0 && calendars.length === 0) throw new Error("none of the calendars could be read");
  return calendars;
}

/** How long all reads of one session may take together. */
export const READS_LIMIT_MS = 120_000;

export interface ConnectedReadDeps {
  accounts(): Promise<ConnectedAccount[]>;
  choices(): AccountChoices;
  mayRead(botId: string, app: string, action: string): boolean;
  read(input: AppRead): Promise<unknown>;
  limitMs?: number;
}

export interface NewMail {
  /** The newest mail not seen yet, newest first. */
  emails: EmailHeader[];
  /** How many more unseen ones were left unread. */
  waiting: number;
  /** There was more than one list holds. */
  more: boolean;
}

/** The reads one check makes for one bot, with the accounts it uses, under one time limit. */
export interface ReadSession {
  apps: Record<ReadApp, ReadState>;
  events(fromMs: number, toMs: number): Promise<CalendarEvent[]>;
  newMail(input: { since: number; seen: ReadonlySet<string>; limit: number }): Promise<NewMail>;
  /** Null only when Gmail says the message is gone. */
  message(messageId: string): Promise<EmailHeader | null>;
  /** Null only when Gmail says the thread is gone. */
  thread(threadId: string): Promise<ThreadMessage[] | null>;
  /** The Gmail account's own address. */
  address(): Promise<string>;
}

export interface ConnectedReads {
  /** Gmail or Google Calendar is connected, with whichever account. Rejects when Home can't be asked. */
  connected(): Promise<boolean>;
  open(botId: string): Promise<ReadSession>;
}

export function createConnectedReads(deps: ConnectedReadDeps): ConnectedReads {
  function sourceOf(app: ReadApp, botId: string, accounts: readonly ConnectedAccount[]): { state: ReadState; account?: ConnectedAccount } {
    const choices = deps.choices();
    if (isDirectLink(choices.bots[botId]?.[app] ?? choices.defaults[app])) return { state: "not-connected" };
    const picked = pickAccount({ app: { id: app, label: READ_APP_NAMES[app] }, botId, accounts, choices });
    if (!picked.ok) return { state: picked.why === "none" ? "not-connected" : "pick-account" };
    return { state: picked.account.needsReconnect ? "signed-out" : "ready", account: picked.account };
  }

  async function sources(botId: string): Promise<Record<ReadApp, { state: ReadState; account?: ConnectedAccount }>> {
    const allowed = (app: ReadApp) => deps.mayRead(botId, app, MAIN_READ[app].action);
    let accounts: ConnectedAccount[] = [], away: ReadTrouble | undefined;
    if (READ_APPS.some(allowed)) {
      try {
        accounts = await deps.accounts();
      } catch (error) {
        away = error instanceof HomeOffline ? "home-offline" : "failed";
      }
    }
    const of = (app: ReadApp) => (!allowed(app) ? { state: "not-allowed" as const } : away ? { state: away } : sourceOf(app, botId, accounts));
    return { gmail: of("gmail"), googlecalendar: of("googlecalendar") };
  }

  async function open(botId: string): Promise<ReadSession> {
    const from = await sources(botId);
    const signal = AbortSignal.timeout(deps.limitMs ?? READS_LIMIT_MS);

    async function get<T>({ app, action }: Read, path: string, parse: (body: unknown) => T): Promise<T> {
      const { state, account } = from[app];
      if (state !== "ready" || !account) throw new Error(`${READ_APP_NAMES[app]} can't be read now: ${state}`);
      const answer = record(await deps.read({ botId, app, account: account.id, action, get: path, signal }));
      if (!answer || !("body" in answer)) throw new Error(`${READ_APP_NAMES[app]} gave an answer without a body`);
      return parse(answer.body);
    }

    async function read<T>(what: Read, path: string, parse: (body: unknown) => T): Promise<T> {
      try {
        return await get(what, path, parse);
      } catch (error) {
        if (error instanceof SourceError) throw error;
        const why = error instanceof AppReadError && (error.why === "signed-out" || error.why === "home-offline") ? error.why : "failed";
        throw new SourceError(what.app, why, signal.aborted ? "the check ran out of time" : errorText(error), error instanceof AppReadError && error.status === 404);
      }
    }

    const orGone = <T>(reading: Promise<T>): Promise<T | null> => reading.catch((error: unknown) => {
      if (error instanceof SourceError && error.gone) return null;
      throw error;
    });

    const message = (id: string) => orGone(read(READS.message, pathTo(["users", "me", "messages", id], [["format", "metadata"], ["metadataHeaders", "From"], ["metadataHeaders", "Subject"]]), messageFromData));

    async function calendarsToRead(): Promise<Array<{ id: string; name: string; owned: boolean }>> {
      if (!deps.mayRead(botId, READS.calendars.app, READS.calendars.action)) return [PRIMARY_CALENDAR];
      const listed = await read(READS.calendars, pathTo(["users", "me", "calendarList"], [["maxResults", "250"], ["fields", CALENDAR_FIELDS]]), calendarsFromData);
      return [...(listed.some((calendar) => calendar.primary) ? [] : [PRIMARY_CALENDAR]), ...listed.filter((calendar) => calendar.read)];
    }

    return {
      apps: { gmail: from.gmail.state, googlecalendar: from.googlecalendar.state },
      async events(fromMs, toMs) {
        const window = [["timeMin", new Date(fromMs).toISOString()], ["timeMax", new Date(toMs).toISOString()]] as const;
        const perCalendar = await inParallel(await calendarsToRead(), AT_ONCE, (calendar) => read(
          READS.events,
          pathTo(["calendars", calendar.id, "events"], [...window, ["singleEvents", "true"], ["orderBy", "startTime"], ["maxResults", "100"], ["showDeleted", "true"], ["fields", EVENT_FIELDS]]),
          (body) => eventsFromData(body, calendar),
        ).catch((error: unknown) => {
          throw error instanceof SourceError ? new SourceError(error.app, error.why, `calendar ${calendar.name}: ${error.message}`) : error;
        }));
        return perCalendar.flat();
      },
      async newMail({ since, seen, limit }) {
        const { ids, more } = await read(READS.inbox, pathTo(["users", "me", "messages"], [
          ["q", `in:inbox after:${Math.floor(since / 1000)} -category:promotions -category:social`], ["maxResults", String(LISTED_MAILS)],
        ]), messageIdsFromData);
        const unseen = ids.filter((id) => !seen.has(id));
        const emails = (await inParallel(unseen.slice(0, limit), AT_ONCE, message)).filter((email) => email !== null);
        return { emails: emails.sort((a, b) => b.at - a.at), waiting: Math.max(0, unseen.length - limit), more };
      },
      message,
      thread: (id) => orGone(read(READS.thread, pathTo(["users", "me", "threads", id], [["format", "metadata"], ["metadataHeaders", "From"], ["fields", THREAD_FIELDS]]), threadFromData)),
      async address() {
        const known = from.gmail.account?.identity?.trim().toLowerCase();
        return known && ADDRESS.test(known) ? known : read(READS.profile, pathTo(["users", "me", "profile"]), profileFromData);
      },
    };
  }

  return {
    connected: async () => (await deps.accounts()).some((account) => (READ_APPS as readonly string[]).includes(account.app)),
    open,
  };
}
