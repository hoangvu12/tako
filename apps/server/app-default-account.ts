import type { ConnectedAccount } from "../../packages/shared/connected-apps.ts";
import { DATA_DIR } from "./config.ts";
import { isDirectLink, readAccountChoices, writeAccountChoices, type AccountChoices } from "./connector-account-choice.ts";
import { serverNamesByApp } from "./mcp-app-accounts.ts";

const VENDOR_SERVERS = /^mcp-(.+)$/;

export interface DefaultAccountDeps {
  bots(): Array<{ id: string }>;
  accounts(): Promise<ConnectedAccount[]>;
  servers(): Record<string, unknown>;
}

async function connectedAccountWithoutPick(slug: string, held: string | undefined, deps: DefaultAccountDeps): Promise<string | undefined> {
  if (isDirectLink(held)) return held;
  const appId = VENDOR_SERVERS.exec(slug)?.[1];
  const servers = appId && (serverNamesByApp(deps.servers()).get(appId) ?? []);
  const connected = servers || (await deps.accounts().catch(() => [])).filter((account) => account.app === slug).map((account) => account.id);
  if (held) return connected.find((id) => id === held);
  return servers || connected.length === 1 ? connected[0] : undefined;
}

const pinnedTo = (account: string, slug: string, bots: Array<{ id: string }>, picks: AccountChoices["bots"]): AccountChoices["bots"] =>
  Object.fromEntries(bots.map(({ id }) => [id, { [slug]: account, ...picks[id] }]));

export async function changeDefaultKeepingBots({ slug, accountId }: { slug: string; accountId: string | null }, deps: DefaultAccountDeps, dir = DATA_DIR): Promise<AccountChoices> {
  const before = await connectedAccountWithoutPick(slug, readAccountChoices(dir).defaults[slug], deps);
  const { defaults: { [slug]: _before, ...defaults }, bots } = readAccountChoices(dir);
  const kept = before && before !== accountId ? pinnedTo(before, slug, deps.bots(), bots) : {};
  const choices = { defaults: accountId ? { ...defaults, [slug]: accountId } : defaults, bots: { ...bots, ...kept } };
  writeAccountChoices(choices, dir);
  return choices;
}
