import { isGoneAccount, type AccountChoices } from "./connector-account-choice.ts";
import { remoteMcpAppFor } from "./remote-mcp-label.ts";

export interface GoneAppAccount { app: string; account?: string; others: string[] }

export const appAccountSlug = (appId: string) => `mcp-${appId}`;

const urlOf = (server: unknown): string | undefined =>
  server && typeof server === "object" && typeof (server as { url?: unknown }).url === "string" ? (server as { url: string }).url : undefined;

export function serverNamesByApp(servers: Readonly<Record<string, unknown>>): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const [name, server] of Object.entries(servers)) {
    const app = remoteMcpAppFor(urlOf(server));
    if (app) groups.set(app.id, [...(groups.get(app.id) ?? []), name]);
  }
  return groups;
}

export function chosenAppAccount(appId: string, names: readonly string[], botId: string, choices: AccountChoices): string | undefined {
  const slug = appAccountSlug(appId);
  const own = choices.bots[botId]?.[slug];
  if (own && names.includes(own)) return own;
  if (own && isGoneAccount(own)) return undefined;
  const usual = choices.defaults[slug];
  return usual && names.includes(usual) ? usual : names[0]!;
}

export function withChosenAppAccounts<T>(servers: Readonly<Record<string, T>>, botId: string, choices: AccountChoices): Record<string, T> {
  const left = new Set<string>();
  for (const [appId, names] of serverNamesByApp(servers)) for (const name of names) if (name !== chosenAppAccount(appId, names, botId, choices)) left.add(name);
  return Object.fromEntries(Object.entries(servers).filter(([name]) => !left.has(name)));
}

export function goneAppAccounts(servers: Readonly<Record<string, unknown>>, botId: string, choices: AccountChoices): GoneAppAccount[] {
  return [...serverNamesByApp(servers)].flatMap(([appId, others]) => {
    const own = choices.bots[botId]?.[appAccountSlug(appId)];
    if (!own || others.includes(own) || !isGoneAccount(own)) return [];
    return [{ app: appId, account: choices.gone?.[own]?.label, others }];
  });
}
