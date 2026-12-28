import { randomUUID } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";

import { RUN_COMMAND_TOOL } from "../../packages/shared/ask-first.ts";
import type { ScriptWords } from "../../packages/shared/script-list.ts";
import type { AskFirstCardRequest, AskFirstOutcome, AskFirstRequest } from "./ask-first.ts";
import type { HeldCall } from "./script-lists.ts";
import type { EarlierRefusal, SavedScript, StepDecision } from "./permissions/decide.ts";
import { serverLine } from "./server-lines.ts";

export const SCRIPT_RUN_HEADER = "x-tako-script-run";

const running = new Map<string, ScriptRun>();

export const scriptRunOf = (headers: IncomingHttpHeaders): ScriptRun | undefined => running.get(String(headers[SCRIPT_RUN_HEADER]));

export const mayRepeat = (name: string, language?: string): string => serverLine(language, "server.approval.forScript", { name });

export type ScriptStop = { why: "needs-yes"; says: string; because?: string } | { why: "would-change"; says: string } | { why: "blocked"; says: string };

const NEEDS_YES = "The script stopped here: this step needs the person's yes, and nobody is asked while a schedule runs a script by itself.";
const WOULD_CHANGE = "The script stopped here: a try-out changes and sends nothing.";

export class ScriptRun {
  readonly id = randomUUID();
  private readonly botName: string;
  readonly words: ScriptWords;
  private readonly answers = new Map<string, Promise<unknown>>();
  readonly heldForTheEnd: HeldCall[] = [];
  readonly saved?: SavedScript;
  readonly onlyLooks: boolean;
  stop?: ScriptStop;
  readonly refusals: EarlierRefusal[] = [];
  computerOff?: string;
  private openCards = 0;
  private waitingSince = 0;
  private waitedMs = 0;
  private declined = false;

  constructor(botName: string, words: ScriptWords, { saved, onlyLooks = false }: { saved?: SavedScript; onlyLooks?: boolean } = {}) {
    this.botName = botName;
    this.words = words;
    this.saved = saved;
    this.onlyLooks = onlyLooks;
    running.set(this.id, this);
  }

  end(): void {
    running.delete(this.id);
  }

  get mustStop(): boolean {
    return this.declined || this.stop !== undefined;
  }

  get alone(): boolean {
    return this.saved?.scheduleInstructions !== undefined;
  }

  get holdForTheEnd(): ((call: HeldCall) => void) | undefined {
    return this.saved ? undefined : (call) => { this.heldForTheEnd.push(call); };
  }

  needsYes(because?: string): string {
    this.stop ??= { why: "needs-yes", says: NEEDS_YES, ...(because ? { because } : {}) };
    return NEEDS_YES;
  }

  wouldChange(): string {
    this.stop ??= { why: "would-change", says: WOULD_CHANGE };
    return WOULD_CHANGE;
  }

  async decided(deciding: Promise<StepDecision>, oneAnswerFor?: string): Promise<StepDecision> {
    const decision = await this.whileCardIsOpen(deciding);
    if (this.alone && decision.outcome === "card") return { outcome: "refused", text: this.needsYes(decision.held) };
    if (decision.outcome === "refused" && decision.earlierAnswer) this.refusals.push({ text: decision.text, earlierAnswer: decision.earlierAnswer });
    if (decision.outcome !== "refused" || !decision.blocked) return decision;
    if (this.hasAnswerFor(oneAnswerFor)) return decision.blocked;
    this.stop ??= { why: "blocked", says: decision.text };
    return decision;
  }

  readonly clockWithoutWaits = (): number => (this.openCards ? this.waitingSince : Date.now()) - this.waitedMs;

  async whileCardIsOpen<T>(answer: Promise<T>): Promise<T> {
    if (!this.openCards) this.waitingSince = Date.now();
    this.openCards += 1;
    try {
      return await answer;
    } finally {
      this.openCards -= 1;
      if (!this.openCards) this.waitedMs += Date.now() - this.waitingSince;
    }
  }

  hasAnswerFor(key: string | undefined): boolean {
    return key !== undefined && this.answers.has(key);
  }

  async ask(request: AskFirstCardRequest & Pick<AskFirstRequest, "oncePerScript">, showCard: (card: AskFirstCardRequest) => Promise<AskFirstOutcome>): Promise<AskFirstOutcome> {
    const key = request.oncePerScript;
    return this.askOnce(key, () => showCard(key === undefined ? request : { ...request, change: this.changeForScript(request), script: { ...this.words, first: request.change } }), (answer) => answer === "deny");
  }

  async askOnce<T>(key: string | undefined, showCard: () => Promise<T>, isNo: (answer: T) => boolean): Promise<T> {
    const known = key === undefined ? undefined : this.answers.get(key) as Promise<T> | undefined;
    const asked = known ?? this.whileCardIsOpen(showCard());
    if (key !== undefined) this.answers.set(key, asked);
    const answer = await asked.catch((notAnswered: unknown) => {
      this.declined = true;
      throw notAnswered;
    });
    if (isNo(answer)) this.declined = true;
    return answer;
  }

  private changeForScript({ tool, subject, change }: AskFirstCardRequest): string {
    return tool === RUN_COMMAND_TOOL
      ? `${change}\n\n${this.botName}'s script may run more commands on ${subject}: your answer counts for all of them. The script:\n${this.words.code}`
      : `${change}\n${mayRepeat(this.botName)}`;
  }
}
