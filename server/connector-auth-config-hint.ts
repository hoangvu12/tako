// Composio answers "Composio does not manage auth for toolkit <slug> and no auth config without required fields is
// available. Please create an auth config manually or specify one in auth_config_override." when a toolkit has no
// Composio-managed sign-in and the Session names none of the project's own auth configs for it.
import type { AuthConfigChoice } from "./composio-project.ts";
import type { ToolkitSession } from "./composio-session.ts";
import { withFailedCallHint } from "./connector-scope-hint.ts";
import { recordsAnswer } from "./records-block.ts";

const NO_MANAGED_AUTH = /does not manage auth for toolkit\s+([A-Za-z0-9_-]+)/i;

function noManagedAuthToolkit(text: string): string | null {
  return NO_MANAGED_AUTH.exec(text)?.[1]?.toLowerCase() ?? null;
}

/** Which of the person's auth configs connects `toolkit`, in words for the bot. */
export function authConfigUseLine(toolkit: string, choice: AuthConfigChoice): string {
  const which = choice.named ? ", the one asked for" : choice.of > 1 ? `, the most recently created of their ${choice.of} enabled ones` : "";
  return `${toolkit} connects with the person's own Composio auth config ${choice.id}${which}.`;
}

function noManagedAuthNote(toolkit: string, ready: ToolkitSession | Error): string {
  if (ready instanceof Error) return `Takodachi note: ${ready.message} Tell the person this. Do not retry this call.`;
  if (ready.choice) {
    return `Takodachi note: ${toolkit} has no Composio-managed sign-in. ${authConfigUseLine(toolkit, ready.choice)} `
      + `Call COMPOSIO_MANAGE_CONNECTIONS with toolkits ["${toolkit}"] to show the person a card that connects it, then `
      + "end the turn. Do not retry this call before that.";
  }
  const unread = ready.readError ? ` Takodachi could not read their auth configs just now (Composio said: ${ready.readError}).` : "";
  return `Takodachi note: ${toolkit} has no Composio-managed sign-in, so it needs an auth config with the person's own `
    + `OAuth app in their Composio project, and there is no enabled one for ${toolkit}.${unread} Tell them to create one `
    + "(Auth Configs → Create in their Composio project, with their app's client ID and secret); Takodachi then uses "
    + `it on its own, and they connect ${toolkit} again. Do not retry this call.`;
}

/** Adds a plain note to a tool result that failed with Composio's no-managed-auth error. The note follows readying that
 * toolkit's auth config (`ready`), so the next connection uses it. */
async function withNoManagedAuthNote(
  bytes: Uint8Array,
  contentType: string,
  toolkit: string,
  ready: () => Promise<ToolkitSession>,
): Promise<Uint8Array> {
  const probe = withFailedCallHint(bytes, contentType, NO_MANAGED_AUTH, () => "", []);
  if (probe === bytes) return bytes;
  const note = noManagedAuthNote(toolkit, await ready().catch((error: unknown) => error instanceof Error ? error : new Error(String(error))));
  return withFailedCallHint(bytes, contentType, NO_MANAGED_AUTH, () => note, []);
}

export async function toolCallAnswer(
  raw: Uint8Array,
  contentType: string,
  asRecords: boolean,
  ready: (toolkit: string) => () => Promise<ToolkitSession>,
): Promise<Uint8Array> {
  const toolkit = noManagedAuthToolkit(new TextDecoder().decode(raw));
  const answer = asRecords ? recordsAnswer(raw, contentType) : raw;
  return toolkit ? withNoManagedAuthNote(answer, contentType, toolkit, ready(toolkit)) : answer;
}
