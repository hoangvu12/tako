import { PretendCheckingAi } from "./pretend-checking-ai.ts";
import { complain, onRedTell } from "./witness.ts";

export interface Turn {
  readonly signedInAs: string;
  readonly isInFastMode: boolean;
  readonly heard: string;
  readonly knows: string;
  readonly worksIn: string;
  uses(tool: string, input: Record<string, unknown>): Promise<string>;
  writes(piece: string): void;
  mayRun(command: string): Promise<boolean>;
  maySearchTheWeb?(query: string): Promise<boolean>;
}
export type Answer = (turn: Turn) => Promise<string>;
export type Answers = Readonly<Record<string, Answer>>;

export class AiFails extends Error {}

export class LimitReached extends Error {
  readonly until: number;

  constructor(until: number) {
    super("its limit is reached");
    this.until = until;
  }
}

const MODELS = Array.from({ length: 40 }, (_, index) => `pretend-vision-${index + 1}`);
const SIDE_REQUESTS: Readonly<Record<string, string>> = {
  "Name the conversation": "A pretend chat",
  "Name the voice call": "A pretend call",
  "You write the answer options for the first message of a new bot": JSON.stringify(["Sort my morning letters", "Find a quiet cafe", "Compare two train tickets", "Draft a birthday card", "Check the garden weather"]),
  "You write one short chat message for": "SKIP",
  "The conversation so far, oldest first": "",
  "Write a context checkpoint of this conversation": "## Goal\nnone",
  "Say ok.": "ok",
};
const CHECK_OF_A_STEP = "You check one step that a person's assistant bot is about to take";
const LAST_ASKED = 10, LINE_LENGTH = 300;

export class PretendAi {
  readonly models = MODELS;
  readonly checking = new PretendCheckingAi();
  everythingGiven = "";
  readonly #answers = new Map<string, Answers>();
  readonly #asked: string[] = [];
  readonly #waiting = new Set<{ tool: string; since: number }>();

  constructor() {
    onRedTell(() => `The pretend AI was asked, newest last:\n${this.#asked.slice(-LAST_ASKED).join("\n")}`);
    onRedTell(() => {
      const waiting = [...this.#waiting].map(({ tool, since }) => `${tool}, for ${((performance.now() - since) / 1000).toFixed(1)} s`);
      return `The bots' commands without an answer yet: ${waiting.join("; ") || "none"}`;
    });
  }

  async waitsFor<Result>(tool: string, answer: Promise<Result>): Promise<Result> {
    const command = { tool, since: performance.now() };
    this.#waiting.add(command);
    try {
      return await answer;
    } finally {
      this.#waiting.delete(command);
    }
  }

  learns(answers: Answers): string {
    const model = MODELS[this.#answers.size];
    if (!model) throw new Error("the pretend AI has no model name left for another bot");
    this.#answers.set(model, answers);
    return model;
  }

  hears(who: string, words: string): void {
    this.#asked.push(`${who}: ${words}`);
  }

  answerTo(model: string, words: string): Answer {
    this.hears(model, words.slice(-LINE_LENGTH));
    const answers = Object.entries(this.#answers.get(model) ?? {}).map(([about, answer]) => ({ saidAt: words.lastIndexOf(about), answer }));
    const saidLast = answers.sort((one, other) => other.saidAt - one.saidAt)[0];
    if (!saidLast || saidLast.saidAt < 0) throw new Error(`no answer of ${model} fits "${words.slice(-LINE_LENGTH)}"`);
    return saidLast.answer;
  }

  async answerToSideRequest(prompt: string): Promise<string> {
    this.hears("beside the chat", prompt.slice(0, LINE_LENGTH));
    if (prompt.startsWith(CHECK_OF_A_STEP)) return await this.checking.answersTo(prompt);
    const fitting = Object.entries(SIDE_REQUESTS).find(([opening]) => prompt.startsWith(opening));
    if (!fitting) throw new Error(`it does not know this kind of request: "${prompt.slice(0, LINE_LENGTH)}"`);
    return fitting[1];
  }

  refuses(error: Error): void {
    complain(new Error(`the pretend AI refused to answer: ${error.message}`));
  }
}
