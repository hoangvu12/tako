let until = 0;
const held: Array<() => void> = [];
let timer: ReturnType<typeof setTimeout> | null = null;

const now = () => globalThis.performance?.now() ?? Date.now();

function schedule(): void {
  if (timer !== null || held.length === 0) return;
  timer = setTimeout(flush, Math.max(0, until - now()));
}

function flush(): void {
  timer = null;
  if (now() < until) { schedule(); return; }
  runHeld();
}

export function releaseSendHold(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  until = 0;
  runHeld();
}

function runHeld(): void {
  while (held.length > 0) {
    const run = held.shift()!;
    try { run(); } catch (error) { queueMicrotask(() => { throw error; }); }
  }
}

export function holdUpdatesFor(ms: number): void {
  until = Math.max(until, now() + ms);
}

export function afterSendMotion(run: () => void): void {
  if (held.length === 0 && now() >= until) { run(); return; }
  held.push(run);
  schedule();
}

/** Tests only. */
export function resetSendHold(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  until = 0;
  held.length = 0;
}
