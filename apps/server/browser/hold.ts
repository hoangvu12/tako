export interface HoldLimits {
  readonly graceMs: number;
  readonly idleMs: number;
}

export const HOLD_LIMITS: HoldLimits = { graceMs: 2 * 60_000, idleMs: 5 * 60_000 };

export class HoldClock {
  #idle: ReturnType<typeof setTimeout> | undefined;
  #grace: ReturnType<typeof setTimeout> | undefined;
  readonly #end: () => void;
  readonly #limits: HoldLimits;

  constructor(end: () => void, limits: HoldLimits = HOLD_LIMITS) {
    this.#end = end;
    this.#limits = limits;
  }

  used(): void {
    clearTimeout(this.#idle);
    this.#idle = this.#after(this.#limits.idleMs);
  }

  watched(open: boolean): void {
    if (open) {
      clearTimeout(this.#grace);
      this.#grace = undefined;
    } else {
      this.#grace ??= this.#after(this.#limits.graceMs);
    }
  }

  stop(): void {
    clearTimeout(this.#idle);
    clearTimeout(this.#grace);
    this.#idle = undefined;
    this.#grace = undefined;
  }

  #after(ms: number): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      this.stop();
      this.#end();
    }, ms);
    timer.unref?.();
    return timer;
  }
}
