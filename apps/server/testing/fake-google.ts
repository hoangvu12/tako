import type { ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import type { AppRun, AppRunResult } from "../app-actions/contract.ts";
import { createAppDoor, type AppDoorDeps, type DoorBot } from "../app-door/door.ts";
import { createConnectedReads } from "../connected-reads.ts";
import type { AccountChoices } from "../connector-account-choice.ts";
import { HomeOffline } from "../home/vault.ts";
import { account, accountsForTests, appsForTests } from "./fake-app-door.ts";
import type { FakeAppCall } from "./fake-apps.ts";

export interface FakeMail { id: string; threadId: string; at: number; from: string; subject: string; snippet: string }

/** One Google account's Gmail and Google Calendar, answering paths the way Google's own API does. */
export class FakeGoogle {
  address: string;
  mails: FakeMail[] = [];
  /** Google Calendar event resources, by calendar id. */
  events: Record<string, unknown[]> = {};
  calendars: Record<string, unknown>[];
  /** While set, the app answers every read with this status. */
  down: { gmail?: number; googlecalendar?: number } = {};
  /** Every path that was read, in order. */
  asked: string[] = [];
  constructor(address = "me@example.test") {
    this.address = address;
    this.calendars = [{ id: address, summary: address, primary: true, accessRole: "owner", selected: true }];
  }

  get(app: string, address: string): { status: number; body: unknown } {
    this.asked.push(address);
    const down = this.down[app as "gmail"];
    if (down) return { status: down, body: { error: { code: down, message: down === 401 ? "Request had invalid authentication credentials." : "Backend Error" } } };
    const url = new URL(address, "https://google.test");
    const parts = url.pathname.split("/").slice(1).map(decodeURIComponent);
    const body = app === "gmail" ? this.gmail(parts.slice(2), url.searchParams) : this.calendar(parts);
    return body === undefined ? { status: 404, body: { error: { code: 404, message: "Requested entity was not found." } } } : { status: 200, body };
  }

  /** The same, as the app's own package gives it to `FakeApps.answer`. */
  answer({ app, input }: FakeAppCall): unknown {
    const { status, body } = this.get(app, String(input.path));
    return status === 200 ? { status, headers: {}, body } : { status, error: (body as { error: { message: string } }).error.message };
  }

  private gmail([what, id]: string[], query: URLSearchParams): unknown {
    const resource = (mail: FakeMail) => ({
      id: mail.id, threadId: mail.threadId, labelIds: ["INBOX"], snippet: mail.snippet, internalDate: String(mail.at),
      payload: { headers: [{ name: "From", value: mail.from }, { name: "Subject", value: mail.subject }] },
    });
    if (what === "profile") return { emailAddress: this.address, messagesTotal: this.mails.length, threadsTotal: this.mails.length, historyId: "1" };
    if (what === "threads") {
      const messages = this.mails.filter((mail) => mail.threadId === id).map(resource);
      return messages.length ? { messages } : undefined;
    }
    if (id) {
      const mail = this.mails.find((one) => one.id === id);
      return mail && resource(mail);
    }
    const after = Number(/after:(\d+)/.exec(query.get("q") ?? "")?.[1]) * 1000, most = Number(query.get("maxResults"));
    const found = this.mails.filter((mail) => mail.at >= after).sort((a, b) => b.at - a.at);
    return {
      ...(found.length ? { messages: found.slice(0, most).map(({ id: messageId, threadId }) => ({ id: messageId, threadId })) } : {}),
      ...(found.length > most ? { nextPageToken: "more" } : {}), resultSizeEstimate: found.length,
    };
  }

  private calendar([what, id, last]: string[]): unknown {
    if (what === "users") return { items: this.calendars };
    if (last !== "events" || !this.calendars.some((one) => one.id === id)) return undefined;
    return { items: this.events[id!] ?? [] };
  }
}

export const GMAIL = account("gmail-1", "gmail", { identity: "me@example.test" });
export const CALENDAR = account("calendar-1", "googlecalendar");

/** The reads Tako makes itself, through the real door, on accounts that answer as `FakeGoogle`. */
export function googleReads(options: { bot?: (id: string) => Partial<DoorBot> | null | undefined; accounts?: ConnectedAccount[]; choices?: AccountChoices; limitMs?: number; answer?: (run: AppRun) => Promise<AppRunResult> } = {}) {
  const google = new FakeGoogle();
  const others: Record<string, FakeGoogle> = {};
  const state = { choices: options.choices ?? { defaults: {}, bots: {} }, homeOffline: false };
  const apps = appsForTests(options.answer ?? (({ app, access, input }) => {
    const mine = Object.entries(others).find(([id]) => String(access.token).startsWith(`${id}-`))?.[1] ?? google;
    const { status, body } = mine.get(app, String(input.path));
    if (status === 200) return { ok: true, output: { status, headers: {}, body }, files: [] };
    return { ok: false, why: status === 401 ? "signed-out" : status === 404 ? "wrong-input" : "unknown", message: (body as { error: { message: string } }).error.message, status };
  }));
  const home = accountsForTests(options.accounts ?? [GMAIL, CALENDAR]);
  const { list, access } = home.accounts;
  home.accounts.list = async () => { if (state.homeOffline) throw new HomeOffline(); return list(); };
  home.accounts.access = async (...asked) => { if (state.homeOffline) throw new HomeOffline(); return access(...asked); };
  const door = createAppDoor({
    actions: apps.actions, accounts: home.accounts, choices: () => state.choices,
    bot: (id) => { const bot = options.bot ? options.bot(id) : {}; return bot && { id, name: "Scout", color: "green", ...bot } as DoorBot; },
  } as Partial<AppDoorDeps> as AppDoorDeps);
  const reads = createConnectedReads({
    accounts: () => home.accounts.list(), choices: () => state.choices, mayRead: door.mayRead, read: door.runRead, ...(options.limitMs ? { limitMs: options.limitMs } : {}),
  });
  return { reads, google, others, state, setAccounts: (accounts: ConnectedAccount[]) => home.set(accounts) };
}
