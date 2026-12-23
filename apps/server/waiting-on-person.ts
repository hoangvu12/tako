// The engines' own prompts stay the only gates: nothing here answers, holds or grants anything.
import { redactSecretsInText } from "./redact.ts";

/** A running turn waited on the person; once they answer it works again. A conversation resting on a card runs no turn
 * and keeps waiting. */
export const turnWaitedOnPerson = <T extends { activity?: string; busy?: boolean }>(waiting: T | null | undefined): waiting is T =>
  waiting?.activity === "waiting-on-you" && waiting.busy === true;

const MAX_ACTIONS = 10;
const MAX_THREADS = 256;

function actionLine(tool: string | undefined, summary: string | undefined): string {
  return redactSecretsInText(tool && summary && !summary.includes(tool) ? `${tool}: ${summary}` : summary || tool || "an action")
    .replace(/\s+/g, " ").trim().slice(0, 160);
}

/** Every engine denies an unanswered approval on its own timer and the turn carries on, so its result can read as done while those actions never ran. */
export class UnansweredApprovals {
  private readonly byThread = new Map<string, { turnId: string; actions: string[] }>();

  record(threadId: string, turnId: string | undefined, tool: string | undefined, summary: string | undefined): void {
    if (!turnId) return;
    const noted = this.byThread.get(threadId);
    const actions = noted?.turnId === turnId ? noted.actions : [];
    const action = actionLine(tool, summary);
    if (!actions.includes(action) && actions.length < MAX_ACTIONS) actions.push(action);
    this.byThread.delete(threadId);
    this.byThread.set(threadId, { turnId, actions });
    if (this.byThread.size > MAX_THREADS) this.byThread.delete(this.byThread.keys().next().value!);
  }

  answered(threadId: string, turnId: string | undefined, tool: string | undefined, summary: string | undefined): void {
    const noted = this.byThread.get(threadId);
    if (!turnId || noted?.turnId !== turnId) return;
    const action = actionLine(tool, summary);
    noted.actions = noted.actions.filter(candidate => candidate !== action);
    if (!noted.actions.length) this.byThread.delete(threadId);
  }

  annotate(threadId: string, turnId: string | undefined, text: string, ok: boolean): string {
    const noted = this.byThread.get(threadId);
    if (!noted || noted.turnId !== turnId) return text;
    const one = noted.actions.length === 1;
    const note = `[Takodachi: nobody answered the ${one ? "approval" : "approvals"} for ${noted.actions.map(action => `“${action}”`).join(", ")} in time, so ${one ? "it" : "they"} did not run. Do not report ${one ? "it" : "them"} as done; ${one ? "it needs" : "they need"} the person's approval.]`;
    if (!text) return note;
    return ok ? `${note}\n\n${text}` : `${text}\n\n${note}`;
  }
}
