// What tells a quiet moment for a downloaded update, from Electron and from the servers this app's window talks to.

/** A server's JSON answer; a failure or a server error throws, since nothing can be known from it. */
async function answer(response) {
  const got = await response;
  if (got.status >= 500 || got.status === 0) throw new Error(`answered ${got.status}`);
  return got.ok ? got.json().catch(() => null) : null;
}

/**
 * @param {{
 *   focused(): boolean,
 *   powerMonitor: { getSystemIdleTime(): number, getSystemIdleState(threshold: number): string, on(event: string, listener: () => void): unknown },
 *   window(): null | { isDestroyed(): boolean, isVisible(): boolean, isMinimized(): boolean },
 *   lastInput(): number,
 *   local(route: string, init?: RequestInit): Promise<Response>,
 *   busy(): string | null,
 * }} deps
 */
export function quietSignals({ focused = () => false, powerMonitor, window, lastInput, local, busy }) {
  return {
    locked: () => powerMonitor.getSystemIdleState(1) === "locked",
    idleMs: () => powerMonitor.getSystemIdleTime() * 1000,
    typedAt: lastInput,
    /** A window of this app has the keyboard: the person may be reading or about to type. */
    focused,
    shown() {
      const win = window();
      return Boolean(win && !win.isDestroyed() && (win.isVisible() || win.isMinimized()));
    },
    busy,
    async work() {
      const held = await answer(local("/api/updates/busy", { signal: AbortSignal.timeout(10_000) }));
      if (!held) throw new Error("This computer's server did not say what it is doing.");
      return held.busy[0] ?? null;
    },
    /** Looks at once when the screen locks: a laptop may sleep soon after. */
    watch(look) {
      powerMonitor.on("lock-screen", () => void look());
    },
  };
}
