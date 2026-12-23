import { appSlug, changesApp, sendsWithApp, type AppCall } from "../../../packages/shared/app-calls.ts";
import { appMailOf } from "../../../packages/shared/app-mail.ts";
import type { AppActionListing, AppListing, ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import { ERROR_DUMP_REFUSAL, sendsErrorDump } from "../../../packages/shared/failed-turn.ts";
import { draftReviewOf, type EmailReview } from "../../../packages/shared/email-review.ts";
import type { ConnectorCall, SendResult } from "../../../packages/shared/outbound.ts";
import { AppConnectError } from "../app-accounts/connect-error.ts";
import type { AppAccounts } from "../app-accounts/contract.ts";
import { AppAccountError } from "../app-accounts/errors.ts";
import type { AppAccess, AppActions, AppFile, AppRunResult } from "../app-actions/contract.ts";
import type { AccountChoices } from "../connector-account-choice.ts";
import type { DecisionRow } from "../decision-log.ts";
import { draftDetour, reserveGmailDraft } from "../gmail-draft-policy.ts";
import { HomeOffline } from "../home/vault.ts";
import { DRY_RUN_REFUSAL } from "../host/routine-guard.ts";
import type { OutboundHold, OutboundHoldBot } from "../outbound-hold.ts";
import { READ_AND_DRAFT_REFUSAL } from "../read-and-draft.ts";
import { pickAccount } from "./account.ts";
import type { AskForChange } from "./change-card.ts";
import { appCallRefusal, appRefusal, type AppBot, type AppRefusal } from "./rules.ts";

export type DoorBot = AppBot & OutboundHoldBot;

/** The bot's turn a call comes from. */
export interface DoorTurn {
  botId: string;
  threadId: string;
  /** Whether the turn still runs with this access. */
  active(): boolean;
  /** The Gmail threads this request already wrote a draft in. */
  drafts: Set<string>;
}

export interface AppRequest {
  app: string;
  action: string;
  account?: string;
  input?: Record<string, unknown>;
}

export interface AppDoorDeps {
  actions: AppActions;
  accounts: AppAccounts;
  bot(id: string, threadId?: string): DoorBot | null | undefined;
  choices(): AccountChoices;
  fullAccess(botId: string, threadId: string): boolean;
  testRun(threadId: string): boolean;
  /** Someone other than the bot's owner drives this conversation. */
  outsideDriven(threadId: string): boolean;
  unattended: { refusesAppCall(bot: DoorBot, threadId: string, call: AppCall): boolean; confines(threadId: string): boolean };
  hold: Pick<OutboundHold, "hold" | "reserve" | "showSendResult">;
  askForChange: AskForChange;
  decide(row: Omit<DecisionRow, "at">): void;
  files: {
    /** The bytes of files the bot named by path, or what is wrong with them. */
    read(botId: string, threadId: string, paths: string[]): AppFile[] | string;
  };
}

export type DoorAnswer =
  | { ok: true; call: AppCall; output: unknown; files: AppFile[] }
  | { ok: false; text: string; app?: AppListing; reconnect?: { account?: ConnectedAccount } };

export type AppMailOutcome =
  | { outcome: "sent"; messageId?: string; refused?: string[] }
  | { outcome: "failed"; reason: string }
  | { outcome: "unknown"; reason: string }
  | { outcome: "changed"; what: string };

/** Nothing was started. */
class Refused extends Error {}
class Changed extends Error {}

export class AppReadError extends Error {
  readonly why: "refused" | "home-offline" | "signed-out" | "failed";
  constructor(why: AppReadError["why"], message: string) {
    super(message);
    this.why = why;
    this.name = "AppReadError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function filePaths(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(filePaths);
  if (!isRecord(value)) return [];
  return typeof value.$file === "string" ? [value.$file] : Object.values(value).flatMap(filePaths);
}

/** What to tell the bot when the accounts couldn't be asked, or null for any other error. */
export function accountsAway(error: unknown): string | null {
  if (error instanceof HomeOffline) return "Not done: the person's home device is offline, and connected apps work again once it's back.";
  return error instanceof AppConnectError ? `Not done: ${error.message}` : null;
}

/** What became of a send whose app answered with an error. */
function unsent(call: AppCall, { why, status }: Extract<AppRunResult, { ok: false }>): "failed" | "unknown" {
  if (why === "not-started" || (why === "wrong-input" && status === undefined)) return "failed";
  const mail = appMailOf(call);
  const turnedDown = status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 409;
  return turnedDown && (!mail || mail.certain) ? "failed" : "unknown";
}

export function createAppDoor(deps: AppDoorDeps) {
  const { actions, accounts } = deps;
  const listingOf = (id: string): AppListing | undefined => actions.apps().find((app) => app.id === id);
  const actionOf = (app: string, name: string): AppActionListing | undefined => actions.actions(app).find((action) => action.name === name);

  function callOf(app: AppListing, action: AppActionListing, input: Record<string, unknown>, account?: ConnectedAccount): AppCall {
    return {
      slug: appSlug(app.id, action.name), arguments: input,
      app: {
        id: app.id, action: action.name, label: action.label, effect: action.effect, ...(action.raw ? { raw: true as const } : {}),
        account: account?.id ?? "", connectedAt: account?.connectedAt ?? 0, ...(account?.identity ? { from: account.identity } : {}), version: actions.version(app.id) ?? "",
      },
    };
  }

  const limitOn = (bot: DoorBot, call: AppCall, app: AppListing): AppRefusal | null => appCallRefusal(bot, call, { ...app, actions: actions.actions(app.id) });

  /** What stops the call right now, by the bot's limits and the list of apps as they are at this moment. */
  function standing(botId: string, threadId: string | undefined, call: AppCall): { bot: DoorBot; app: AppListing } | AppRefusal {
    const bot = deps.bot(botId, threadId);
    if (!bot) return { rule: "no-bot", text: "This bot no longer exists." };
    const app = listingOf(call.app.id);
    const action = actionOf(call.app.id, call.app.action);
    if (!app || !action) return { rule: "unknown-action", text: "Tako has no such action any more." };
    if (action.effect !== call.app.effect || action.raw !== call.app.raw) return { rule: "changed-action", text: `"${action.label}" works differently since this was asked. Ask again.` };
    return limitOn(bot, call, app) ?? { bot, app };
  }

  /** Runs one checked call. `recheck` is asked right before the action starts and stops it by throwing. */
  async function start({ botId, threadId }: { botId: string; threadId?: string }, call: AppCall, files: AppFile[], recheck?: () => void): Promise<AppRunResult & { reconnect?: true }> {
    const { id: app, action, account, connectedAt, version } = call.app;
    const input = (call.arguments ?? {}) as Record<string, unknown>;
    const attempt = async (refused?: AppAccess) => {
      const { access, connectedAt: since } = await accounts.access(app, account, refused ? { refused } : undefined);
      if (since !== connectedAt) throw new Changed("another sign-in took this account's place");
      let stopped: Error | undefined, begun = false;
      const beforeStart = () => {
        try {
          const now = standing(botId, threadId, call);
          if ("rule" in now) throw new Refused(now.text);
          if (actions.version(app) !== version) throw new Changed(`${now.app.label} was updated since this was asked`);
          recheck?.();
          begun = true;
        } catch (error) {
          stopped = error instanceof Changed ? error : new Refused((error as Error).message);
          throw stopped;
        }
      };
      const result = await actions.run({ app, action, access, input, files, beforeStart })
        .catch((error: unknown): AppRunResult => ({ ok: false, why: begun ? "unknown" : "not-started", message: (error as Error).message }));
      if (stopped) throw stopped;
      return { access, result };
    };
    const turnedDown = ({ result }: { result: AppRunResult }) => !result.ok && result.why === "signed-out";
    let last = await attempt();
    if (turnedDown(last) && !changesApp(call)) last = await attempt(last.access);
    if (!turnedDown(last)) return last.result;
    try {
      await accounts.access(app, account, { refused: last.access });
      return last.result;
    } catch (error) {
      return { ...last.result, ...(error instanceof AppAccountError ? { reconnect: true as const } : {}) };
    }
  }

  async function accountFor(bot: DoorBot, app: AppListing, wanted?: string): Promise<ConnectedAccount | Extract<DoorAnswer, { ok: false }>> {
    const picked = pickAccount({ app, wanted, botId: bot.id, accounts: await accounts.list(), choices: deps.choices() });
    if (!picked.ok) return { ok: false, text: picked.text, app };
    if (picked.account.needsReconnect) return signedOut(app, picked.account);
    return picked.account;
  }

  const signedOut = (app: AppListing, account?: ConnectedAccount): Extract<DoorAnswer, { ok: false }> =>
    ({ ok: false, app, reconnect: account ? { account } : {}, text: `${app.id} is signed out (its sign-in expired or was revoked), so this did not run.` });

  /** The saved draft a send would put out, read with the bot's own limits. */
  async function savedDraft(turn: DoorTurn, call: AppCall, id: string): Promise<EmailReview | null> {
    const app = listingOf(call.app.id), read = actionOf("gmail", "gmail_get_draft"), account = (await accounts.list()).find((one) => one.id === call.app.account);
    if (app?.id !== "gmail" || !read || !account) return null;
    const result = await start(turn, callOf(app, read, { draft_id: id }, account), []);
    return result.ok ? draftReviewOf(result.output) : null;
  }

  /** What a person has to say yes to first, by the bot's level and what the call does. */
  async function approval(turn: DoorTurn, bot: DoorBot, app: AppListing, call: AppCall): Promise<{ held?: { approved: boolean; full: boolean; card?: string }; text?: string }> {
    const full = deps.fullAccess(turn.botId, turn.threadId), outside = deps.outsideDriven(turn.threadId);
    const ask = async () => {
      const refused = await deps.askForChange({ bot, threadId: turn.threadId, call, app, active: turn.active });
      return refused ? { text: refused } : {};
    };
    if (sendsWithApp(call)) {
      const answer = await deps.hold.hold({ bot, threadId: turn.threadId, tool: call.slug, calls: [call], opaque: call.app.raw === true, fullAccess: full, active: turn.active, readDraft: (id) => savedDraft(turn, call, id) });
      if (!answer.ok) return { text: answer.text };
      const held = { approved: answer.approved, full, ...(answer.approvedCardId ? { card: answer.approvedCardId } : {}) };
      return { held, ...(outside && !answer.approved ? await ask() : {}) };
    }
    const answeredByFence = deps.unattended.confines(turn.threadId);
    if (answeredByFence || (!outside && (!changesApp(call) || (full && !call.app.raw)))) return {};
    return ask();
  }

  /** One call from a bot's turn, from what it asked for to the app's answer. */
  async function run(turn: DoorTurn, request: AppRequest): Promise<DoorAnswer> {
    const bot = deps.bot(turn.botId, turn.threadId);
    if (!bot) return { ok: false, text: "This bot no longer exists." };
    const app = listingOf(request.app), action = actionOf(request.app, request.action);
    const slug = appSlug(request.app, request.action);
    const log = (decision: "auto-approved" | "auto-denied", rule: string) =>
      deps.decide({ threadId: turn.threadId, botId: bot.id, botName: bot.name, tool: slug, decision, source: "connector-scope", rule });
    const refuse = (rule: string, text: string): DoorAnswer => { log("auto-denied", rule); return { ok: false, text }; };
    if (!app) return refuse("unknown-app", `Tako has no app "${request.app}". Look for it with find_app_actions.`);
    if (!action) return refuse("unknown-action", `${app.label} has no action "${request.action}". Look for it with find_app_actions; names are exact.`);
    const input = request.input ?? {};
    const asked = callOf(app, action, input);
    const refused = limitOn(bot, asked, app);
    if (refused) return refuse(refused.rule, refused.text);
    const detour = draftDetour(asked);
    if (detour) return { ok: false, text: detour };
    if (deps.unattended.refusesAppCall(bot, turn.threadId, asked)) return { ok: false, text: READ_AND_DRAFT_REFUSAL };
    if (changesApp(asked) && deps.testRun(turn.threadId)) return refuse("test-run", DRY_RUN_REFUSAL);
    if (sendsWithApp(asked) && sendsErrorDump([asked])) return refuse("error-dump", ERROR_DUMP_REFUSAL);
    let account: ConnectedAccount | undefined, card: string | undefined;
    const showOnCard = (result: SendResult) => deps.hold.showSendResult(turn.threadId, card, result);
    try {
      const found = await accountFor(bot, app, request.account);
      if ("ok" in found) return found;
      account = found;
      const call = callOf(app, action, input, account);
      const files = deps.files.read(bot.id, turn.threadId, filePaths(input));
      if (typeof files === "string") return { ok: false, text: files };
      log("auto-approved", bot.connectorTools ? `connectorTools.${app.id}` : bot.connectorScopes ? `scope:${app.id}` : "apps");
      const { held, text } = await approval(turn, bot, app, call);
      if (text) return { ok: false, text };
      card = held?.card;
      const result = await start(turn, call, files, () => {
        if (!turn.active()) throw new Error("the turn that asked for this has ended.");
        const repeated = reserveGmailDraft(call, turn.drafts);
        if (repeated) throw new Error(repeated);
        if (held) {
          deps.hold.reserve({ bot: deps.bot(turn.botId, turn.threadId)!, threadId: turn.threadId, tool: slug, calls: [call], opaque: action.raw === true, approved: held.approved,
            fullAccess: held.full && deps.fullAccess(turn.botId, turn.threadId) });
        }
      });
      showOnCard({ state: result.ok ? "sent" : unsent(call, result) });
      if (result.ok) return { ok: true, call, output: result.output, files: result.files };
      return result.reconnect ? signedOut(app, account) : failed(app, call, result);
    } catch (error) {
      showOnCard({ state: "failed" });
      if (error instanceof AppAccountError) return signedOut(app, account);
      if (error instanceof Changed) return { ok: false, text: `Not done: ${error.message}. Make the call again.` };
      if (error instanceof Refused) return { ok: false, text: `Not done: ${error.message}` };
      const away = accountsAway(error);
      if (away) return { ok: false, text: away };
      throw error;
    }
  }

  function failed(app: AppListing, call: AppCall, { why, message, status }: Extract<AppRunResult, { ok: false }>): DoorAnswer {
    const said = `${app.label} said: ${message}${status ? ` (HTTP ${status})` : ""}`;
    if (why === "signed-out") {
      return { ok: false, text: `${said}\nThe sign-in was renewed. ${changesApp(call) ? "Check whether the change happened before making the call again." : "Make the call again."}` };
    }
    const next: Record<Exclude<typeof why, "signed-out">, string> = {
      "not-allowed": "The connected account isn't allowed to do this, so the same call fails again.",
      "wrong-input": `${status === undefined ? "Nothing was done. " : changesApp(call) ? "Part of it may have happened, so check in the app first. " : ""}read_app_action shows the input "${call.app.action}" takes.`,
      "too-many-requests": "The app is limiting requests. Wait a little before one more try.",
      "not-started": "Nothing was done.",
      unknown: changesApp(call) ? "It may or may not have happened. Check in the app before trying again." : "",
    };
    return { ok: false, text: `${said}\n${next[why]}`.trim() };
  }

  async function runAppMail({ botId, threadId, call, files }: { botId: string; threadId: string; call: ConnectorCall; files: { name: string; bytes: Uint8Array }[] }): Promise<AppMailOutcome> {
    const target = call.app, mail = appMailOf(call);
    if (!target || !mail) return { outcome: "failed", reason: "This isn't an email from a connected app." };
    const mailCall: AppCall = { ...call, app: target };
    let started = false;
    try {
      const refs = filePaths(call.arguments);
      if (refs.length !== files.length) return { outcome: "failed", reason: "The attachments aren't the ones this email was written with." };
      const result = await start({ botId, threadId }, mailCall, files.map((file, index) => ({ ref: refs[index]!, ...file })), () => { started = true; });
      if (result.ok) {
        const sent = isRecord(result.output) && isRecord(result.output.data) ? result.output.data : result.output;
        const id = isRecord(sent) ? sent.id ?? sent.messageId : undefined;
        return { outcome: "sent", ...(typeof id === "string" ? { messageId: id } : {}) };
      }
      return { outcome: unsent(mailCall, result), reason: result.message };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (error instanceof Changed) return { outcome: "changed", what: reason };
      return { outcome: started ? "unknown" : "failed", reason };
    } finally {
      deps.decide({ threadId, botId, tool: call.slug, decision: started ? "auto-approved" : "auto-denied", source: "outbound", rule: "app-mail" });
    }
  }

  async function runRead({ botId, app: appId, account: accountId, action: name, input }: { botId: string; app: string; account: string; action: string; input: unknown }): Promise<unknown> {
    const app = listingOf(appId), action = actionOf(appId, name);
    if (!app || !action || action.effect !== "read" || action.raw) throw new AppReadError("refused", "Only an app's own reading actions run here.");
    try {
      const account = (await accounts.list()).find((one) => one.id === accountId && one.app === appId);
      if (!account || account.needsReconnect) throw new AppAccountError(account ? "needs-reconnect" : "gone");
      const result = await start({ botId }, callOf(app, action, isRecord(input) ? input : {}, account), []);
      if (result.ok) return result.output;
      throw new AppReadError(result.why === "signed-out" ? "signed-out" : "failed", result.message);
    } catch (error) {
      if (error instanceof AppReadError) throw error;
      const why = error instanceof AppAccountError ? "signed-out" : error instanceof HomeOffline ? "home-offline" : error instanceof Refused || error instanceof Changed ? "refused" : "failed";
      throw new AppReadError(why, error instanceof Error ? error.message : String(error));
    }
  }

  /** What a field of an action can be set to, read from the bot's account. */
  async function choices(turn: DoorTurn, request: AppRequest, field: string, search?: string): Promise<{ label: string; value: unknown }[] | string> {
    const bot = deps.bot(turn.botId, turn.threadId), app = listingOf(request.app), action = actionOf(request.app, request.action);
    if (!bot || !app || !action || action.raw || !open(bot, app)(action) || deps.unattended.confines(turn.threadId) || deps.outsideDriven(turn.threadId)) return "This bot may not look that up.";
    try {
      const account = await accountFor(bot, app, request.account);
      if ("ok" in account) return account.text;
      const { access } = await accounts.access(app.id, account.id);
      return await actions.choices({ app: app.id, action: action.name, access, input: request.input ?? {}, field, ...(search ? { search } : {}),
        beforeStart: () => { if (!turn.active()) throw new Refused("the turn that asked for this has ended."); } });
    } catch (error) {
      return accountsAway(error) ?? `${app.label} did not answer: ${(error as Error).message}`;
    }
  }

  /** The actions this bot may run, for finding and reading about them. */
  function open(bot: DoorBot, app: AppListing): (action: AppActionListing) => boolean {
    if (appRefusal(bot, app)) return () => false;
    return (action) => {
      const refusal = limitOn(bot, callOf(app, action, action.raw ? { method: "GET", path: "/" } : {}), app);
      return refusal === null;
    };
  }

  return { run, runAppMail, runRead, choices, open, listingOf, actionOf };
}

export type AppDoor = ReturnType<typeof createAppDoor>;
