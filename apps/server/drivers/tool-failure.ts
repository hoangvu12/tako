const SHOWN = 3;
const NAME_CHARS = 80;

const quoted = (name: string) => `“${name.length > NAME_CHARS ? `${name.slice(0, NAME_CHARS - 1)}…` : name}”`;

function list(names: readonly string[]): string {
  const shown = names.slice(0, SHOWN).map(quoted);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown[0] ?? "";
}

export function toolFailureMessage(failed: readonly string[], refused: readonly string[]): string {
  const notAllowed = [...new Set(refused)];
  const broke = [...new Set(failed)].filter((name) => !notAllowed.includes(name));
  const calls = (names: readonly string[]) => `${names.length === 1 ? "the tool call" : "the tool calls"} ${list(names)}`;
  const wasnt = notAllowed.length === 1 ? "wasn't allowed" : "weren't allowed";
  const why = broke.length && notAllowed.length ? `${calls(broke)} failed and ${list(notAllowed)} ${wasnt}`
    : broke.length ? `${calls(broke)} failed`
    : notAllowed.length ? `${calls(notAllowed)} ${wasnt}`
    : "a tool call failed";
  const after = broke.length || !notAllowed.length ? "the failed step shows the error" : "that step didn't run";
  return `Stopped because ${why}. The bot's reply isn't proof the work was done; ${after}.`;
}

/** a turn's stop line came from `toolFailureMessage`: the guard stopped it on a failed or refused call, not the person */
export function isToolFailureStop(text: unknown): boolean {
  return typeof text === "string" && /^Stopped because (?:the tool calls? |a tool call failed)/.test(text.trimStart());
}
