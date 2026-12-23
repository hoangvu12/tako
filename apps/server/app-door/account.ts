import type { ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import type { AccountChoices } from "../connector-account-choice.ts";

export type AccountPick =
  | { ok: true; account: ConnectedAccount }
  | { ok: false; why: "none" | "ask"; text: string };

const nameOf = (account: ConnectedAccount): string => account.identity && account.identity !== account.label ? `${account.label} (${account.identity})` : account.label;
const isDirectLink = (choice: string | undefined): boolean => choice?.startsWith("mcp-") === true;

/** The account a call uses: the one it names, else the bot's own, else the app's default, else the only one. */
export function pickAccount({ app, wanted, botId, accounts, choices }: {
  app: { id: string; label: string };
  wanted?: string;
  botId: string;
  accounts: readonly ConnectedAccount[];
  choices: AccountChoices;
}): AccountPick {
  const connected = accounts.filter((account) => account.app === app.id);
  if (!connected.length) return { ok: false, why: "none", text: `${app.label} isn't connected yet. Call connect_apps with ["${app.id}"] to show the person a card.` };
  const names = connected.map(nameOf).join(", ");
  if (wanted) {
    const asked = wanted.trim().toLowerCase();
    const matching = connected.filter((account) => account.id === wanted || [account.label, account.identity].some((name) => name?.toLowerCase() === asked));
    if (matching.length === 1) return { ok: true, account: matching[0]! };
    return { ok: false, why: "ask", text: `${matching.length ? "More than one" : "No"} ${app.label} account is called "${wanted}". Connected: ${names}.` };
  }
  const own = choices.bots[botId]?.[app.id];
  const standard = choices.defaults[app.id];
  if (isDirectLink(own ?? standard)) return { ok: false, why: "ask", text: `This bot uses ${app.label} through its own connection. Use that connection's tools, or name one of these accounts: ${names}.` };
  const chosen = own ?? standard;
  const found = connected.find((account) => account.id === chosen);
  if (found) return { ok: true, account: found };
  if (own) return { ok: false, why: "ask", text: `The ${app.label} account picked for this bot isn't connected any more. Ask the person which one to use: ${names}. They can also pick it in the bot's Access settings.` };
  if (connected.length === 1) return { ok: true, account: connected[0]! };
  return { ok: false, why: "ask", text: `Several ${app.label} accounts are connected: ${names}. Ask the person which one to use, then pass it as account.` };
}
