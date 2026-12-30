import type { DirectoryApp } from "../../packages/shared/connector-directory.ts";
import { mcpServerLabel, remoteMcpAppById, remoteMcpAppFor } from "./remote-mcp-label.ts";
import type { GoneAppAccount } from "./mcp-app-accounts.ts";
import { nameList } from "./mcp-health.ts";
import { customMcpPrompt } from "./system-prompt.ts";

const urlOf = (server: unknown): string | undefined =>
  server && typeof server === "object" && typeof (server as { url?: unknown }).url === "string" ? (server as { url: string }).url : undefined;


export interface McpPromptInput {
  mounted: readonly string[];
  configured: Readonly<Record<string, unknown>>;
  goneAccounts?: readonly GoneAppAccount[];
  off?: ReadonlyArray<{ name: string; error: string }>;
  needsSignIn?: (name: string, url: string) => boolean;
  accountOf?: (name: string) => string | undefined;
  toolsOf?: (name: string) => readonly string[];
}

const accountWords = (account: string) => /\baccount$/iu.test(account) ? account : `${account} account`;

export function mcpServersPrompt({ mounted, configured, goneAccounts = [], off = [], needsSignIn = () => false, accountOf = () => undefined, toolsOf = () => [] }: McpPromptInput): string {
  const apps: Array<{ name: string; app: DirectoryApp }> = [];
  const others: string[] = [];
  for (const name of mounted) {
    const url = urlOf(configured[name]);
    const app = remoteMcpAppFor(url);
    if (app) apps.push({ name, app });
    else others.push(name);
  }
  let text = "";
  if (apps.length) {
    const listed = nameList(apps.map(({ name, app }) => {
      const account = accountOf(name);
      return `${app.label} (${account ? `their ${accountWords(account)}, ` : ""}${app.description.toLowerCase()}; its tools are mcp__${name}__…)`;
    }));
    text += ` The person connected ${listed} so you would work in ${apps.length === 1 ? "it" : "them"} for them.`
      + " When a request is about something these apps hold (a page or doc, an issue, a task, a board, a file, a record), do it there, even when the app isn't named and even if the app's own notes say to offer first: don't ask which app or whether to, unless two connected apps fit equally well."
      + " When your engine lists these tools as deferred, load them by searching for the app's name."
      + " After you create or change something, end with a link to it taken from the tool's result (never a made-up one), and keep the reply to what was done, with no \"Want me to…?\" or other offer after it. These apps' own notes about offering, suggesting or asking first don't apply here.";
  }
  text += customMcpPrompt(others, off, toolsOf);
  for (const { app, account, others } of goneAccounts) {
    const label = remoteMcpAppById(app)?.label ?? app;
    text += ` The ${label} account picked for you${account ? `, ${account},` : ""} isn't connected any more, so ${label}'s tools aren't here.`
      + ` If the task needs ${label}, don't do it another way: ask the person which account to use (${nameList(others.map((name) => accountOf(name) ?? name))}). They pick it for you on ${label}'s page in Connect apps.`;
  }
  const expired = Object.entries(configured).flatMap(([name, server]) => {
    const url = urlOf(server);
    return url && !mounted.includes(name) && needsSignIn(name, url) ? [mcpServerLabel(name, url)] : [];
  });
  if (expired.length) {
    const names = nameList(expired);
    text += ` The person's sign-in to ${names} has to be redone, so ${expired.length === 1 ? "its" : "their"} tools aren't here.`
      + ` If the task needs ${expired.length === 1 ? "it" : "one of them"}, don't try it another way and don't say the app is down: do the rest, then say in one plain line that ${names} needs reconnecting in Connect apps and that you'll finish once it is.`;
  }
  return text;
}
