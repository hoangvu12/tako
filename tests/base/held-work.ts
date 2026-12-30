import { withinTimeLeft } from "./time-left.ts";

export class HeldWork {
  readonly #work: string;
  readonly #hasBegun = Promise.withResolvers<void>();
  readonly #mayGoOn = Promise.withResolvers<void>();

  constructor(work: string) {
    this.#work = work;
  }

  async isHeldHere(): Promise<void> {
    this.#hasBegun.resolve();
    await this.#mayGoOn.promise;
  }

  async hasBegun(): Promise<void> {
    await withinTimeLeft(`${this.#work} has begun`, this.#hasBegun.promise);
  }

  goesOn(): void {
    this.#mayGoOn.resolve();
  }
}
