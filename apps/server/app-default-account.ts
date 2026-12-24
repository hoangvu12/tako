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

/** Changes the account an app starts new bots with (null clears it). A bot here that followed the one before keeps it,
 * as a pick of its own. */
export async function setDefaultAccount({ slug, accountId }: { slug: string; accountId: string | null }, deps: DefaultAccountDeps, dir = DATA_DIR): Promise<AccountChoices> {
  const before = await accountWithoutPick(slug, readAccountChoices(dir), deps);
  const { defaults: { [slug]: _before, ...defaults }, bots } = readAccountChoices(dir);
  const keeping = before && before !== accountId ? deps.bots().map(({ id }) => [id, { [slug]: before, ...bots[id] }]) : [];
  const choices = { defaults: accountId ? { ...defaults, [slug]: accountId } : defaults, bots: { ...bots, ...Object.fromEntries(keeping) } };
  writeAccountChoices(choices, dir);
  return choices;
}
