import { withinTimeLeft } from "./time-left.ts";

export class GetsStuck {
  readonly #work: string;
  readonly #isStuck = Promise.withResolvers<void>();
  times = 0;

  constructor(work: string) {
    this.#work = work;
  }

  async theFirstTime(): Promise<void> {
    this.times += 1;
    if (this.times > 1) return;
    this.#isStuck.resolve();
    await new Promise(() => {});
  }

  async isInTheMiddle(): Promise<void> {
    await withinTimeLeft(`${this.#work} is in the middle`, this.#isStuck.promise);
  }
}
