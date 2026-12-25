async function answer(response) {
  const got = await response;
  if (got.status >= 500 || got.status === 0) throw new Error(`answered ${got.status}`);
  return got.ok ? got.json().catch(() => null) : null;
}

export function quietSignals({ focused = () => false, powerMonitor, window, lastInput, local, busy }) {
  return {
    locked: () => powerMonitor.getSystemIdleState(1) === "locked",
    idleMs: () => powerMonitor.getSystemIdleTime() * 1000,
    typedAt: lastInput,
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
    watch(look) {
      powerMonitor.on("lock-screen", () => void look());
    },
  };
}
