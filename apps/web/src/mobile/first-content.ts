export function contentShown(root: ParentNode): boolean {
  const loaders = [...root.querySelectorAll<HTMLElement>("[data-mascot-loader]")];
  return loaders.length === 0 || loaders.some((loader) => loader.style.opacity !== "0");
}

let coming = false;
const waiting = new Set<() => void>();

export function contentComing(): void {
  coming = true;
  for (const ready of waiting) ready();
}

export function whenContentShown(done: () => void, root: ParentNode = document, frame: (callback: () => void) => number = requestAnimationFrame): () => void {
  let stopped = false;
  const finish = () => {
    if (stopped) return;
    stopped = true;
    waiting.delete(finish);
    frame(done);
  };
  const tick = () => {
    if (stopped) return;
    if (coming || contentShown(root)) finish();
    else frame(tick);
  };
  waiting.add(finish);
  frame(tick);
  return () => { stopped = true; waiting.delete(finish); };
}

/** The native launch screen's own fade once it is told to go (the splash plugin's default fadeOutDuration). */
export const LAUNCH_FADE_MS = 200;
let launchGone = false;
const afterLaunch = new Set<() => void>();

export function noteLaunchScreenGone(): void {
  if (launchGone) return;
  launchGone = true;
  for (const run of Array.from(afterLaunch)) run();
  afterLaunch.clear();
}

export function launchScreenGone(): boolean {
  return launchGone;
}

export function whenLaunchScreenGone(run: () => void): () => void {
  if (launchGone) { run(); return () => {}; }
  afterLaunch.add(run);
  return () => { afterLaunch.delete(run); };
}

/** Tests only. */
export function resetLaunchScreen(): void {
  launchGone = false;
  afterLaunch.clear();
}
