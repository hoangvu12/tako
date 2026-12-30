export type Later = (run: () => void, ms: number) => void;

export interface OwedStart {
  isWanted(): boolean;
  isBusy(): boolean;
  start(): void;
  dropped?(): void;
}

const LOOK_MS = 400;

const inTime: Later = (run, ms) => { setTimeout(run, ms).unref?.(); };

export function startOnceFree(owed: OwedStart, later: Later = inTime, firstLookMs = LOOK_MS): void {
  later(() => {
    if (!owed.isWanted()) owed.dropped?.();
    else if (owed.isBusy()) startOnceFree(owed, later);
    else owed.start();
  }, firstLookMs);
}
