import { rmSync } from "node:fs";
import { join } from "node:path";

export function demoUpdateFlag(userData) {
  return join(userData, "demo-update");
}

const VERSION = "9.9.9";

export function createDemoUpdater({ flag, onState, relaunch }) {
  let available = null, progress = null, ready = null, ticking = null;
  const state = () => ({ ready, available, progress });
  const tell = () => onState(state());
  return {
    start() { setTimeout(() => { available = VERSION; tell(); }, 3000); },
    state,
    check() {
      if (ready || ticking) return Promise.resolve(VERSION);
      progress = 0; tell();
      ticking = setInterval(() => {
        progress = Math.min(1, progress + 0.1);
        if (progress >= 1) { clearInterval(ticking); ticking = null; progress = null; ready = VERSION; }
        tell();
      }, 400);
      return Promise.resolve(VERSION);
    },
    restart() {
      if (!ready) return false;
      try { rmSync(flag, { force: true }); } catch {}
      relaunch();
      return true;
    },
  };
}
