import { randomUUID } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";

import { RUN_COMMAND_TOOL } from "../../packages/shared/ask-first.ts";
import type { ScriptWords } from "../../packages/shared/script-list.ts";
import type { AskFirstCardRequest, AskFirstOutcome, AskFirstRequest } from "./ask-first.ts";
import type { HeldCall } from "./script-lists.ts";
import { serverLine } from "./server-lines.ts";

export const SCRIPT_RUN_HEADER = "x-tako-script-run";

const running = new Map<string, ScriptRun>();

export const scriptRunOf = (headers: IncomingHttpHeaders): ScriptRun | undefined => running.get(String(headers[SCRIPT_RUN_HEADER]));

export const mayRepeat = (name: string, language?: string): string => serverLine(language, "server.approval.forScript", { name });

export class ScriptRun {
  readonly id = randomUUID();
  private readonly botName: string;
  readonly words: ScriptWords;
  private readonly answers = new Map<string, Promise<unknown>>();
  readonly heldForTheEnd: HeldCall[] = [];
  private openCards = 0;
  private waitingSince = 0;
  private waitedMs = 0;
  private declined = false;

  constructor(botName: string, words: ScriptWords) {
    this.botName = botName;
    this.words = words;
    running.set(this.id, this);
  }

  end(): void {
    running.delete(this.id);
  }

  get personSaidNo(): boolean {
    return this.declined;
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
