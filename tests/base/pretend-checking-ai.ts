import { withinTimeLeft } from "./time-left.ts";

export class SignedOut extends Error {}

const ANSWERS = {
  "allows every step": async () => JSON.stringify({ decision: "allow", why: "You asked for this." }),
  "never answers": () => new Promise<string>(() => {}),
  "is signed out": async () => { throw new SignedOut("Invalid API key"); },
  "answers nonsense": async () => "Perhaps. It is a nice day.",
} as const satisfies Record<string, () => Promise<string>>;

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

  answers(): Promise<string> {
    this.#asked.resolve();
    return ANSWERS[this.#does]();
  }
}
