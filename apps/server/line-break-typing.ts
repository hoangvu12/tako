// agent-browser 0.45.1's agent_browser_type sends a bare Enter keydown per line break, and Enter sends the message in X and
// Instagram DMs, WhatsApp, Slack, Telegram, Discord and iMessage: a multi-line message went out one line at a time. Its
// press takes "Shift+Enter", and its type into the same selector again goes on at the caret.

type Args = Record<string, unknown>;
type Result = Record<string, unknown>;

const BREAK = /\r\n|\r|\n/u;
const TRAILING_BREAKS = /(?:\r\n|\r|\n)+$/u;

/** The lines of `text` to type with a Shift+Return between each; a trailing run of line breaks stays on the last line,
 * typed as it came. Null when there is no line break inside the text. */
export function linesToType(text: string): string[] | null {
  const tail = TRAILING_BREAKS.exec(text)?.[0] ?? "";
  const lines = text.slice(0, text.length - tail.length).split(BREAK);
  if (lines.length < 2) return null;
  lines[lines.length - 1] += tail;
  return lines;
}

function typedNote(lines: readonly string[]): string {
  const sent = TRAILING_BREAKS.test(lines[lines.length - 1] ?? "")
    ? " The text ended with a line break, typed as Enter, which sends in most chat apps: look at the conversation before sending anything again."
    : " Nothing was sent: check the field holds all of it, then send it once.";
  return `Typed ${lines.length} lines as one draft, each line break as Shift+Enter.${sent}`;
}

export interface EngineCall {
  name: string;
  arguments: Args;
  /** The line of the text this call begins or types. */
  line: number;
}

/** agent-browser calls for an agent_browser_type whose text has a line break inside it: each line typed into the same
 * field, with a Shift+Enter between, so a chat box keeps the whole message as one draft. Null for any other call. */
export function agentBrowserTypeInLines(name: string, args: unknown): { lines: string[]; calls: EngineCall[] } | null {
  if (name !== "agent_browser_type" || !args || typeof args !== "object") return null;
  const given = args as Args;
  if (typeof given.text !== "string") return null;
  const lines = linesToType(given.text);
  if (!lines) return null;
  const again = Object.fromEntries(Object.entries(given).filter(([key]) => key !== "clear"));
  const calls: EngineCall[] = [];
  let typed = false;
  for (const [index, line] of lines.entries()) {
    if (index > 0) calls.push({ name: "agent_browser_press", arguments: { key: "Shift+Enter" }, line: index });
    if (!line) continue;
    calls.push({ name: "agent_browser_type", arguments: { ...(typed ? again : given), text: line }, line: index });
    typed = true;
  }
  return { lines, calls };
}

const isFailure = (result: unknown) => !result || typeof result !== "object" || (result as Result).isError === true;

/** Runs the calls from agentBrowserTypeInLines in order through `run` and answers as the one call the bot made. */
export async function runAgentBrowserTypeInLines(
  { lines, calls }: { lines: readonly string[]; calls: readonly EngineCall[] },
  run: (call: EngineCall) => Promise<unknown>,
): Promise<unknown> {
  let last: unknown;
  for (const [index, call] of calls.entries()) {
    const result = await run(call);
    if (isFailure(result)) {
      if (index === 0) return result;
      const shown = result && typeof result === "object" ? result as Result : {};
      const content = Array.isArray(shown.content) ? shown.content : [];
      return { ...shown, isError: true, content: [{ type: "text", text:
        `Only ${call.line} of ${lines.length} lines went in (as one draft: line breaks are Shift+Enter, so nothing was sent), then the next step failed. ` +
        "Take a snapshot and add only what is missing; never type the whole text again. The failure:" }, ...content] };
    }
    last = result;
  }
  const shown = last as Result;
  const content = Array.isArray(shown.content) ? shown.content : [];
  return { ...shown, content: [{ type: "text", text: typedNote(lines) }, ...content] };
}
