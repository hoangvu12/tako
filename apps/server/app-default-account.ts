import { accountForBotWithoutPick, workingAccountsOldestFirst, type ConnectedAccount } from "../../packages/shared/connected-apps.ts";
import { appServerWorks } from "../../packages/shared/connector-directory.ts";
import { DATA_DIR } from "./config.ts";
import { accountChoicesToChange, isDirectLink, readAccountChoices, writeAccountChoices, type AccountChoices } from "./connector-account-choice.ts";
import { remoteMcpAppFor } from "./remote-mcp-label.ts";

const VENDOR_SERVERS = /^mcp-(.+)$/;

export interface DefaultAccountDeps {
  bots(): Array<{ id: string }>;
  accounts(): Promise<ConnectedAccount[]>;
  servers(): Array<{ name: string; url?: string; enabled: boolean; auth?: "signed-in" | "needs-sign-in" }>;
}

interface AppsAccounts { all: Array<{ id: string }>; working: Array<{ id: string }> }

function vendorServers(appId: string, servers: ReturnType<DefaultAccountDeps["servers"]>): AppsAccounts {
  const own = servers.flatMap((server) => {
    const app = remoteMcpAppFor(server.url);
    return app?.id === appId ? [{ id: server.name, works: appServerWorks(app, server) }] : [];
  });
  return { all: own, working: own.filter((server) => server.works) };
}

async function accountsOf(slug: string, deps: DefaultAccountDeps): Promise<AppsAccounts> {
  const appId = VENDOR_SERVERS.exec(slug)?.[1];
  if (appId) return vendorServers(appId, deps.servers());
  const all = (await deps.accounts().catch(() => [])).filter((account) => account.app === slug);
  return { all, working: workingAccountsOldestFirst(all) };
}

async function accountInUse(slug: string, stored: string | undefined, deps: DefaultAccountDeps): Promise<string | undefined> {
  if (!VENDOR_SERVERS.test(slug) && isDirectLink(stored)) return stored;
  const { all, working } = await accountsOf(slug, deps);
  const storedIsGone = stored !== undefined && !all.some((account) => account.id === stored);
  return storedIsGone ? undefined : accountForBotWithoutPick(working, stored)?.id;
}

const pinnedTo = (account: string, slug: string, bots: Array<{ id: string }>, picks: AccountChoices["bots"]): AccountChoices["bots"] =>
  Object.fromEntries(bots.map(({ id }) => [id, { [slug]: account, ...picks[id] }]));

export async function changeDefaultKeepingBots({ slug, accountId }: { slug: string; accountId: string | null }, deps: DefaultAccountDeps, dir = DATA_DIR): Promise<AccountChoices> {
  const before = await accountInUse(slug, readAccountChoices(dir).defaults[slug], deps);
  const { defaults: { [slug]: _before, ...defaults }, bots, gone } = accountChoicesToChange(dir);
  const kept = before && before !== accountId ? pinnedTo(before, slug, deps.bots(), bots) : {};
  const choices = { defaults: accountId ? { ...defaults, [slug]: accountId } : defaults, bots: { ...bots, ...kept }, gone };
  writeAccountChoices(choices, dir);
  return choices;
}
