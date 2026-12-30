import { PretendCheckingAi } from "./pretend-checking-ai.ts";
import { complain, onRedTell } from "./witness.ts";

export interface Turn {
  uses(tool: string, input: Record<string, unknown>): Promise<string>;
}
export type Answer = (turn: Turn) => Promise<string>;
export type Answers = Readonly<Record<string, Answer>>;

export class AiFails extends Error {}

const MODELS = Array.from({ length: 40 }, (_, index) => `pretend-${index + 1}`);
const SIDE_REQUESTS: Readonly<Record<string, string>> = {
  "Name the conversation": "A pretend chat",
  "You write the answer options for the first message of a new bot": JSON.stringify(["Sort my morning letters", "Find a quiet cafe", "Compare two train tickets", "Draft a birthday card", "Check the garden weather"]),
  "You write one short chat message for": "SKIP",
};
const CHECK_OF_A_STEP = "You check one step that a person's assistant bot is about to take";
const LAST_ASKED = 10, LINE_LENGTH = 300;

export class PretendAi {
  readonly models = MODELS;
  readonly checking = new PretendCheckingAi();
  everythingGiven = "";
  readonly #answers = new Map<string, Answers>();
  readonly #asked: string[] = [];

  constructor() {
    onRedTell(() => `The pretend AI was asked, newest last:\n${this.#asked.slice(-LAST_ASKED).join("\n")}`);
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
    const fitting = Object.entries(this.#answers.get(model) ?? {}).filter(([about]) => words.includes(about));
    if (fitting.length !== 1) throw new Error(`${fitting.length} answers of ${model} fit "${words.slice(-LINE_LENGTH)}"`);
    return fitting[0]![1];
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
