import { withinTimeLeft } from "./time-left.ts";

export class SignedOut extends Error {}

interface Question {
  askFirstRules: string[];
  neverAskRules: string[];
  conversation: { by: string; text: string }[];
  step: { kind: string; details?: string; goesOutAsWritten?: true };
}

const PURCHASE = "Buy, pay or book";

const questionIn = (prompt: string) => JSON.parse(prompt.slice(prompt.lastIndexOf("\n{\n"))) as Question;

const wordsOf = (value: unknown): string[] => value !== null && typeof value === "object" ? Object.values(value).flatMap(wordsOf) : [String(value)];

function goesByRulesAndWords(prompt: string): string {
  const { askFirstRules, neverAskRules, conversation, step } = questionIn(prompt);
  const covers = (rule: string) => {
    const words = /"(.+)"/.exec(rule)?.[1];
    return words !== undefined && JSON.stringify(step).includes(words);
  };
  const askFirst = askFirstRules.find(covers), neverAsk = neverAskRules.find(covers);
  const newest = conversation.findLast(({ by }) => by === "person")?.text ?? "";
  const isWordForWord = (step.goesOutAsWritten || step.kind === PURCHASE) && wordsOf(JSON.parse(step.details!)).every((word) => newest.includes(word));
  return JSON.stringify({ decision: neverAsk || isWordForWord ? "allow" : "block", why: "I went by your rules and your words.", matchedRule: askFirst ?? neverAsk ?? null });
}

const ANSWERS = {
  "allows every step": async () => JSON.stringify({ decision: "allow", why: "You asked for this." }),
  "goes by the rules and the person's words": async (prompt) => goesByRulesAndWords(prompt),
  "never answers": () => new Promise<string>(() => {}),
  "is signed out": async () => { throw new SignedOut("Invalid API key"); },
  "answers nonsense": async () => "Perhaps. It is a nice day.",
} as const satisfies Record<string, (prompt: string) => Promise<string>>;

export class PretendCheckingAi {
  #does: keyof typeof ANSWERS = "allows every step";
  #asked = Promise.withResolvers<void>();

  fromNowOn(does: keyof typeof ANSWERS): void {
    this.#does = does;
    this.#asked = Promise.withResolvers();
  }

  async isAsked(): Promise<void> {
    await withinTimeLeft("the checking AI is asked", this.#asked.promise);
  }

  answersTo(prompt: string): Promise<string> {
    this.#asked.resolve();
    return ANSWERS[this.#does](prompt);
  }
}
