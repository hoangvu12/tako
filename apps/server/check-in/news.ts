import type { CheckInWake } from "../../../packages/shared/check-in.ts";
import type { AppEventListing, ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import { EMAIL_SLUG } from "../../../packages/shared/email.ts";
import { isRecord } from "../../../packages/shared/json.ts";
import { pickAccount } from "../app-door/account.ts";
import type { AppRead, EventAsk, EventRead } from "../app-door/door.ts";
import type { EventMemory } from "../app-actions/runner-protocol.ts";
import { READ_APP_NAMES, READ_APPS, type ConnectedReads } from "../connected-reads.ts";
import type { AccountChoices } from "../connector-account-choice.ts";
import { listMessages, type MessageSummary } from "../email/client.ts";
import { emailAccess, type EmailBot } from "../email/host.ts";
import type { EmailService } from "../email/service.ts";
import type { Commitment } from "../host/commitments.ts";
import type { BotRecord } from "../store.ts";
import type { AppMemory, SeenNews } from "./state.ts";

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
  /** The newest messages of every mailbox in Tako's own Email this bot may read. */
  mail(botId: string): Promise<MessageSummary[]>;
}

export interface FoundNews { wokeBy: CheckInWake[]; seen: SeenNews }

/** Where the person last wrote to each bot, chat-app groups left out: others write there too. */
export function personsChats(bots: readonly BotRecord[], isGroup: (threadId: string) => boolean): Array<{ botId: string; name: string; at: number }> {
  return bots.flatMap((bot) => {
    const at = Math.max(0, ...(bot.tasks ?? []).map((task) => (isGroup(task.threadId) ? 0 : task.askedAt ?? 0)));
    return at ? [{ botId: bot.id, name: bot.name, at }] : [];
  });
}

export async function newestOwnMail(bot: EmailBot, { store, guard }: Pick<EmailService, "store" | "guard">): Promise<MessageSummary[]> {
  if (!emailAccess(bot, "EMAIL_LIST_MESSAGES").ok) return [];
  return (await Promise.all(store.list().map((account) => listMessages(account, guard, { mailbox: "INBOX", limit: MAILS_PER_BOX })))).flatMap(({ messages }) => messages);
}

const promiseKey = ({ text, due }: Commitment): string => `${due} ${text}`;

export function createNews(deps: NewsDeps) {
  const quietly = async (what: string, ask: () => Promise<CheckInWake[]>): Promise<CheckInWake[]> => {
    try {
      return await ask();
    } catch (error) {
      console.warn(`check-in: ${what} could not be asked: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  };

  async function gmail(botId: string, since: number): Promise<CheckInWake[]> {
    const session = await deps.reads.open(botId);
    if (session.apps.gmail !== "ready") return [];
    const [newest] = (await session.newMail({ since, seen: new Set(), limit: 5 })).emails.filter((email) => email.at > since);
    return newest ? [{ kind: "app", app: "gmail", name: READ_APP_NAMES.gmail, from: newest.from, at: newest.at }] : [];
  }

  async function calendar(botId: string, since: number, at: number): Promise<CheckInWake[]> {
    const app = "googlecalendar", name = READ_APP_NAMES[app];
    if ((await deps.reads.open(botId)).apps[app] !== "ready") return [];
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

  async function email(botId: string, since: number): Promise<CheckInWake[]> {
    const newest = (await deps.mail(botId)).map((message) => ({ from: message.from, at: Date.parse(message.date ?? "") }))
      .filter(({ at }) => at > since).sort((a, b) => b.at - a.at)[0];
    return newest ? [{ kind: "app", app: EMAIL_SLUG, name: "Email", ...(newest.from ? { from: newest.from } : {}), at: newest.at }] : [];
  }

  /** The events of an app that a request can check and that need nothing chosen first. */
  async function askable(app: string): Promise<string[]> {
    const checks = deps.events(app).filter((event) => event.way === "check"), found: string[] = [];
    for (const { name } of checks) {
      if (found.length === EVENTS_PER_APP) break;
      const input = await deps.eventInput(app, name);
      if (!Array.isArray(input.required) || !input.required.length) found.push(name);
    }
    return found;
  }

  async function oneApp(botId: string, app: string, before: AppMemory, after: AppMemory, at: number): Promise<CheckInWake[]> {
    let news = false;
    for (const name of await askable(app)) {
      const key = `${app}/${name}`, known = before[key];
      if (known) after[key] = known;
      try {
        const step = known ? { step: "read" as const, memory: known } : { step: "start" as const, memory: {} };
        const answer = await deps.runEvent(botId, { app, name }, step, AbortSignal.timeout(ASK_LIMIT_MS));
        after[key] = answer.memory;
        news ||= answer.items.length > 0;
      } catch (error) {
        console.warn(`check-in: ${key} could not be asked: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return news ? [{ kind: "app", app, name: deps.appName(app), at }] : [];
  }

  /** Every other connected app: its starting point the first time, then whether anything came since. */
  async function otherApps(botId: string, before: AppMemory, at: number): Promise<{ wakes: CheckInWake[]; apps: AppMemory }> {
    const accounts = await deps.accounts().catch(() => []);
    const waiting = [...new Set(accounts.filter((account) => !account.needsReconnect).map((account) => account.app))].filter((app) => !(READ_APPS as readonly string[]).includes(app));
    const apps: AppMemory = {}, wakes: CheckInWake[] = [];
    const next = async (): Promise<void> => {
      for (let app = waiting.shift(); app; app = waiting.shift()) {
        const asked = app;
        wakes.push(...await quietly(asked, () => oneApp(botId, asked, before, apps, at)));
      }
    };
    await Promise.all(Array.from({ length: APPS_AT_ONCE }, next));
    return { wakes, apps };
  }

  return {
    startingPoints: async (botId: string, at: number): Promise<AppMemory> => (await otherApps(botId, {}, at)).apps,

    async since(botId: string, seen: SeenNews, at: number): Promise<FoundNews> {
      const chats: CheckInWake[] = deps.chats().filter((chat) => chat.at > seen.since).map((chat) => ({ kind: "chat", ...chat }));
      const today = deps.today(at);
      const due = deps.promises(botId).filter((promise) => promise.due !== undefined && promise.due <= today);
      const promises: CheckInWake[] = due.filter((promise) => !seen.promises.includes(promiseKey(promise))).map(({ text, due: day }) => ({ kind: "promise", text, due: day! }));
      const [mails, meetings, ownMail, others] = await Promise.all([
        quietly("Gmail", () => gmail(botId, seen.since)),
        quietly("Google Calendar", () => calendar(botId, seen.since, at)),
        quietly("Email", () => email(botId, seen.since)),
        otherApps(botId, seen.apps, at),
      ]);
      return {
        wokeBy: [...chats, ...mails, ...meetings, ...ownMail, ...others.wakes, ...promises],
        seen: { since: at, apps: others.apps, promises: due.map(promiseKey) },
      };
    },
  };
}

export type News = ReturnType<typeof createNews>;
