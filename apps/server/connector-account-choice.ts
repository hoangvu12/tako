// Which connected account each app uses when it has more than one: a default per app, and a bot's own pick over it,
// kept in the person's own data folder beside config.json.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { listChanged } from "./list-changes.ts";
import type { ConnectedAccount } from "../../packages/shared/connected-apps.ts";
import { DATA_DIR } from "./config.ts";
import { mayExist, setAsideOrRefuse } from "./registry-file.ts";
import { PASS, type RouteHandler } from "./routes/table.ts";

const BOT_ID = /^[\w-]{1,80}$/;
export const ACCOUNT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const picks = z.record(z.string().regex(/^[a-z0-9_][a-z0-9_-]{0,80}$/), z.string().regex(ACCOUNT_ID));
const MAX_ENTRIES = 20_000;

export const isDirectLink = (choice: string | undefined): boolean => choice?.startsWith("mcp-") === true;

export const goneAccounts = z.record(z.string().regex(ACCOUNT_ID), z.object({ label: z.string().optional(), identity: z.string().optional() }));
export type GoneAccount = z.infer<typeof goneAccounts>[string];
const GONE = "gone-";
export const isGoneAccount = (choice: string): boolean => choice.startsWith(GONE);

const choicesSchema = z.object({ defaults: picks.default({}), bots: z.record(z.string().regex(BOT_ID), picks).default({}), gone: goneAccounts.optional() });
export type AccountChoices = z.infer<typeof choicesSchema>;

const file = (dir: string) => join(dir, "connector-accounts.json");

export function accountChoicesOrThrow(dir = DATA_DIR): AccountChoices {
  if (!mayExist(file(dir))) return { defaults: {}, bots: {} };
  return choicesSchema.parse(JSON.parse(readFileSync(file(dir), "utf8")));
}

export function readAccountChoices(dir = DATA_DIR): AccountChoices {
  try {
    return accountChoicesOrThrow(dir);
  } catch {
    return { defaults: {}, bots: {} };
  }
}

export function accountChoicesToChange(dir: string): AccountChoices {
  try {
    return accountChoicesOrThrow(dir);
  } catch {
    setAsideOrRefuse(file(dir));
    return { defaults: {}, bots: {} };
  }
}

export interface BotAccounts { accounts: Record<string, string>; goneAccounts: Record<string, GoneAccount> }

const listeners = new Set<() => void>();
export function onAccountChoice(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function stillPicked({ gone, ...choices }: AccountChoices): AccountChoices {
  const picked = new Set(Object.values(choices.bots).flatMap((own) => Object.values(own)));
  const kept = Object.entries(gone ?? {}).filter(([id]) => picked.has(id));
  return kept.length ? { ...choices, gone: Object.fromEntries(kept) } : choices;
}

export function writeAccountChoices(choices: AccountChoices, dir: string): void {
  mkdirSync(dir, { recursive: true });
  const temporary = `${file(dir)}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(stillPicked(choices), null, 2), { mode: 0o600 });
  renameSync(temporary, file(dir));
  listChanged("connected-apps");
  for (const listener of listeners) { try { listener(); } catch (error) { console.warn(`connected apps: the account choice was saved here, but not shared with the other devices: ${error instanceof Error ? error.message : String(error)}`); } }
}

/** Sets (or with null clears) the default for an app, or one bot's pick for it. */
export function setAccountChoice(input: { slug: string; accountId: string | null; botId?: string | null }, dir = DATA_DIR): AccountChoices {
  const choices = accountChoicesToChange(dir);
  const target = input.botId ? (choices.bots[input.botId] ??= {}) : choices.defaults;
  if (input.accountId) target[input.slug] = input.accountId;
  else delete target[input.slug];
  if (input.botId && !Object.keys(choices.bots[input.botId]!).length) delete choices.bots[input.botId];
  writeAccountChoices(choices, dir);
  return choices;
}

export function accountsOfBot(botId: string, dir = DATA_DIR): BotAccounts {
  const { bots, gone = {} } = readAccountChoices(dir), accounts = bots[botId] ?? {}, picked = Object.values(accounts);
  return { accounts, goneAccounts: Object.fromEntries(Object.entries(gone).filter(([id]) => picked.includes(id))) };
}

export function replaceBotAccounts(botId: string, { accounts, goneAccounts }: BotAccounts, dir = DATA_DIR): void {
  if (!Object.keys(accounts).length) return forgetBotAccounts(botId, dir);
  const choices = accountChoicesToChange(dir);
  writeAccountChoices({ ...choices, bots: { ...choices.bots, [botId]: accounts }, gone: { ...choices.gone, ...goneAccounts } }, dir);
}

export function forgetBotAccounts(botId: string, dir = DATA_DIR): void {
  const choices = readAccountChoices(dir);
  const { [botId]: held, ...bots } = choices.bots;
  if (held) writeAccountChoices({ ...choices, bots }, dir);
}

function repick(choices: AccountChoices, moves: (slug: string, picked: string) => boolean, to: string): AccountChoices["bots"] {
  return Object.fromEntries(Object.entries(choices.bots).map(([botId, own]) =>
    [botId, Object.fromEntries(Object.entries(own).map(([slug, picked]) => [slug, moves(slug, picked) ? to : picked]))]));
}

export function markAccountGone(accountId: string, was: GoneAccount, dir = DATA_DIR): void {
  const isPicked = Object.values(readAccountChoices(dir).bots).some((own) => Object.values(own).includes(accountId));
  if (!isPicked) return;
  const choices = accountChoicesToChange(dir), goneId = `${GONE}${randomBytes(8).toString("hex")}`;
  writeAccountChoices({ ...choices, bots: repick(choices, (_slug, picked) => picked === accountId, goneId), gone: { ...choices.gone, [goneId]: was } }, dir);
}

export function restoreAccount({ id, app, identity }: ConnectedAccount, dir = DATA_DIR): void {
  const { bots, gone = {} } = readAccountChoices(dir), address = identity?.toLowerCase();
  const isBack = (slug: string, picked: string) => slug === app && address !== undefined && gone[picked]?.identity?.toLowerCase() === address;
  if (!Object.values(bots).some((own) => Object.entries(own).some(([slug, picked]) => isBack(slug, picked)))) return;
  const choices = accountChoicesToChange(dir);
  writeAccountChoices({ ...choices, bots: repick(choices, isBack, id) }, dir);
}

export function keepDefaultAccount(app: string, accounts: readonly ConnectedAccount[], dir = DATA_DIR): void {
  const { [app]: held } = readAccountChoices(dir).defaults;
  const own = accounts.filter((account) => account.app === app);
  const defaultStillConnected = held && (isDirectLink(held) || own.some((account) => account.id === held));
  if (defaultStillConnected) return;
  const onlyAccount = own.length === 1 ? own[0]!.id : null;
  if (onlyAccount || held) setAccountChoice({ slug: app, accountId: onlyAccount }, dir);
}

const entries = (choices: AccountChoices) => Object.keys(choices.defaults).length
  + Object.values(choices.bots).reduce((total, own) => total + Object.keys(own).length, 0);

const CHOICE = /^\/api\/connectors\/([a-z0-9_][a-z0-9_-]{0,80})\/account-choice$/;
const choiceBody = z.object({ accountId: z.string().regex(ACCOUNT_ID).nullable(), botId: z.string().regex(BOT_ID).nullable().optional() }).strict();

/** GET /api/connectors/account-choices: every default and pick. PUT …/<slug>/account-choice {accountId, botId?}: set the
 * account new bots use (every bot already here keeps its own), or with a botId that bot's pick (null clears it). */
export function createAccountChoiceRoutes({ dir, setDefault }: { dir?: string; setDefault: (choice: { slug: string; accountId: string | null }) => Promise<AccountChoices> }): RouteHandler {
  return async ({ res, path, method, json, readBody, req }) => {
    if (path === "/api/connectors/account-choices" && method === "GET") return json(res, 200, readAccountChoices(dir));
    const m = CHOICE.exec(path);
    if (!m || method !== "PUT") return PASS;
    const parsed = choiceBody.safeParse(await readBody(req));
    if (!parsed.success) return json(res, 400, { error: "accountId must be an account id or null; botId a bot id" });
    if (parsed.data.accountId && entries(readAccountChoices(dir)) >= MAX_ENTRIES) return json(res, 409, { error: "Too many account choices" });
    const { accountId, botId } = parsed.data;
    return json(res, 200, botId ? setAccountChoice({ slug: m[1]!, accountId, botId }, dir) : await setDefault({ slug: m[1]!, accountId }));
  };
}
