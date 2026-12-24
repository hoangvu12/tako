import type { ConnectedAccount } from "../../packages/shared/connected-apps.ts";
import { pickAccount } from "./app-door/account.ts";
import { DATA_DIR } from "./config.ts";
import { isDirectLink, readAccountChoices, writeAccountChoices, type AccountChoices } from "./connector-account-choice.ts";
import { appAccountGroups, chosenAppAccount } from "./mcp-app-accounts.ts";

const VENDOR_SERVERS = /^mcp-(.+)$/;
const NO_BOT = "";

export interface DefaultAccountDeps {
  bots(): Array<{ id: string }>;
  accounts(): Promise<ConnectedAccount[]>;
  servers(): Record<string, unknown>;
}

async function accountWithoutPick(slug: string, choices: AccountChoices, deps: DefaultAccountDeps): Promise<string | undefined> {
  const held = choices.defaults[slug];
  if (isDirectLink(held)) return held;
  const appId = VENDOR_SERVERS.exec(slug)?.[1];
  const names = appId && appAccountGroups(deps.servers()).get(appId);
  if (names) return chosenAppAccount(appId, names, NO_BOT, choices);
  const accounts = await deps.accounts().catch(() => null);
  if (!accounts) return held;
  const pick = pickAccount({ app: { id: slug, label: slug }, botId: NO_BOT, accounts, choices });
  return pick.ok ? pick.account.id : undefined;
}

const pinnedTo = (account: string, slug: string, bots: Array<{ id: string }>, picks: AccountChoices["bots"]): AccountChoices["bots"] =>
  Object.fromEntries(bots.map(({ id }) => [id, { [slug]: account, ...picks[id] }]));

export async function changeDefaultKeepingBots({ slug, accountId }: { slug: string; accountId: string | null }, deps: DefaultAccountDeps, dir = DATA_DIR): Promise<AccountChoices> {
  const before = await accountWithoutPick(slug, readAccountChoices(dir), deps);
  const { defaults: { [slug]: _before, ...defaults }, bots } = readAccountChoices(dir);
  const kept = before && before !== accountId ? pinnedTo(before, slug, deps.bots(), bots) : {};
  const choices = { defaults: accountId ? { ...defaults, [slug]: accountId } : defaults, bots: { ...bots, ...kept } };
  writeAccountChoices(choices, dir);
  return choices;
}
