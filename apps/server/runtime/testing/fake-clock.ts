import type { Clock } from "../types.ts";

export class FakeClock implements Clock {
  #now = 1_760_000_000_000;

  now(): number {
    return this.#now;
  }

  advance(ms: number): void {
    this.#now += ms;
  }
}
