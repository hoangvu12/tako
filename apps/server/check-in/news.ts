import type { CheckInWake } from "../../../packages/shared/check-in.ts";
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
import type { Commitment } from "../host/commitments.ts";
import type { BotRecord } from "../store.ts";
import type { EventMemories, SeenNews } from "./state.ts";

const DAY = 24 * 60 * 60_000;
/** Google Calendar API v3 refuses an `updatedMin` too far back with 410; it names no limit, reports say about 28 days. */
const CALENDAR_BACK_MS = 20 * DAY;
const EVENTS_PER_APP = 3;
const MAILS_PER_BOX = 10;
const APPS_AT_ONCE = 4;
const ASK_LIMIT_MS = 60_000;

export interface NewsDeps {
  chats(): Array<{ botId: string; name: string; at: number }>;
  promises(botId: string): Commitment[];
  today(at: number): string;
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

export interface FoundNews { wokeBy: CheckInWake[]; seen: SeenNews }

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

const promiseKey = ({ text, due }: Commitment): string => `${due} ${text}`;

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

  async function calendar(botId: string, since: number, at: number): Promise<CheckInWake[]> {
    const app = "googlecalendar", name = READ_APP_NAMES[app];
    if (!await readyToRead(botId, app)) return [];
    const picked = pickAccount({ app: { id: app, label: name }, botId, accounts: await deps.accounts(), choices: deps.choices() });
    if (!picked.ok) return [];
    const asked = new URLSearchParams({ updatedMin: new Date(Math.max(since, at - CALENDAR_BACK_MS)).toISOString(), singleEvents: "true", maxResults: "50", fields: "items(updated,organizer(displayName,email,self))" });
    const answer = await deps.read({ botId, app, account: picked.account.id, action: "google_calendar_list_events", get: `/calendars/primary/events?${asked}`, signal: AbortSignal.timeout(ASK_LIMIT_MS) });
    const items = isRecord(answer) && isRecord(answer.body) && Array.isArray(answer.body.items) ? answer.body.items.filter(isRecord) : [];
    const newest = items.map((item) => ({ changedAt: Date.parse(String(item.updated)), organizer: isRecord(item.organizer) ? item.organizer : {} }))
      .filter(({ changedAt }) => changedAt > since).sort((a, b) => b.changedAt - a.changedAt)[0];
    if (!newest) return [];
    const { displayName, email, self } = newest.organizer;
    const from = self === true ? undefined : displayName ?? email;
    return [{ kind: "app", app, name, ...(typeof from === "string" ? { from } : {}), at: newest.changedAt }];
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

  return {
    startingPoints: async (botId: string, at: number): Promise<EventMemories> => (await newsFromAppsWithoutOwnReader(botId, {}, at)).apps,

    async since(botId: string, seen: SeenNews, at: number): Promise<FoundNews> {
      const chats: CheckInWake[] = deps.chats().filter((chat) => chat.at > seen.since).map((chat) => ({ kind: "chat", ...chat }));
      const today = deps.today(at);
      const due = deps.promises(botId).filter((promise) => promise.due !== undefined && promise.due <= today);
      const promises: CheckInWake[] = due.filter((promise) => !seen.wokenPromiseKeys.includes(promiseKey(promise))).map(({ text, due: day }) => ({ kind: "promise", text, due: day! }));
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
        ask("googlecalendar", (since) => calendar(botId, since, at)),
        newsFromAppsWithoutOwnReader(botId, seen.apps, at),
        ...deps.mailboxes(botId).map((mailbox) => ask(`mailbox/${mailbox.address}`, (since) => email(mailbox, since))),
      ]);
      return {
        wokeBy: [...chats, ...mails, ...meetings, ...ownMail.flat(), ...others.wakes, ...promises],
        seen: { since: at, unansweredSince, apps: others.apps, wokenPromiseKeys: due.map(promiseKey) },
      };
    },
  };
}

export type News = ReturnType<typeof createNews>;
