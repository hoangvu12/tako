import {
  defaultUpdateProbes, fetchSignedRelease, installedVersion, npmInstallOf, rollbackNpm, stageNpm, swapNpm, takeUpdateLock, UpdateError,
  type StagedNpm, type UpdateProbes,
} from "./cli-update.ts";
import { automaticOff, readSelfUpdate, SERVE_PARENT_ENV, updateSelfUpdate } from "./self-update-state.ts";
import type { InstallKind } from "./update-check.ts";
import { newerVersion } from "./update-check.ts";

export const FIRST_LOOK_MS = 3 * 60_000;
export const LOOK_EVERY_MS = 30 * 60_000;
export const IDLE_RETRY_MS = 60_000;

export interface SelfUpdaterDeps {
  install: InstallKind;
  current: string;
  serverRoot: string;
  dataDir: string;
  env: NodeJS.ProcessEnv;
  idle(): boolean;
  reserve(): (() => void) | null;
  restart(): void;
  log(line: string): void;
  probes?: UpdateProbes;
  now?: () => number;
  random?: () => number;
  setTimer?: (run: () => void, ms: number) => void;
}

export function selfUpdateBlocked(deps: Pick<SelfUpdaterDeps, "install" | "serverRoot" | "dataDir" | "env">, probes: Pick<UpdateProbes, "platform" | "writable">): string | null {
  if (deps.install !== "npm") return `this install (${deps.install}) is updated another way`;
  const off = automaticOff(deps.env, deps.dataDir);
  if (off) return off === "env" ? "TAKO_AUTO_UPDATE turns automatic updates off" : "automatic updates are off (tako update --auto turns them on)";
  const where = npmInstallOf(deps.serverRoot, probes.platform);
  if (!where) return "this copy does not run from a lasting npm install";
  if (deps.env[SERVE_PARENT_ENV] !== "1") return "it was not started by tako serve, so nothing would start the new version";
  if (!probes.writable(where.modules)) return `this account cannot write ${where.prefix}; run tako update as the account that installed it`;
  return null;
}

export function createSelfUpdater(deps: SelfUpdaterDeps) {
  const probes = deps.probes ?? defaultUpdateProbes(deps.current, deps.serverRoot, deps.dataDir);
  const random = deps.random ?? Math.random;
  const setTimer = deps.setTimer ?? ((run, ms) => { setTimeout(run, ms).unref(); });
  let staged: StagedNpm | null = null;
  let lastBlocked: string | null | undefined;
  let restarting = false;

  const say = (line: string) => deps.log(`update: ${line}`);
  const cause = (error: unknown) => {
    const raw = error instanceof UpdateError ? error.raw : error;
    return `${error instanceof Error ? error.message : String(error)}${raw && raw !== error ? ` (${raw instanceof Error ? raw.message : String(raw)})` : ""}`;
  };

  async function tick(): Promise<number> {
    if (restarting) return LOOK_EVERY_MS;
    const blocked = selfUpdateBlocked(deps, probes);
    if (blocked !== lastBlocked) {
      lastBlocked = blocked;
      say(blocked ? `automatic updates are not running: ${blocked}` : "automatic updates are on");
    }
    if (blocked) return LOOK_EVERY_MS;
    const release = await fetchSignedRelease(probes);
    const latest = release.latest;
    if (!newerVersion(latest, deps.current) || readSelfUpdate(deps.dataDir).refused.includes(latest)) return LOOK_EVERY_MS;
    if (staged?.version !== latest) {
      if (!deps.idle()) return IDLE_RETRY_MS;
      const where = npmInstallOf(deps.serverRoot, probes.platform)!;
      const unlock = takeUpdateLock(where);
      if (!unlock) return IDLE_RETRY_MS * 5;
      try {
        say(`installing ${latest} beside ${deps.current}`);
        staged = await stageNpm(probes, release, say, false);
      } finally {
        unlock();
      }
    }
    const hold = deps.reserve();
    if (!hold) return IDLE_RETRY_MS;
    const unlock = takeUpdateLock(staged.where);
    if (!unlock) { hold(); return IDLE_RETRY_MS; }
    try {
      updateSelfUpdate(deps.dataDir, (state) => { state.pending = { from: deps.current, to: staged!.version, at: (deps.now ?? Date.now)() }; });
      swapNpm(staged);
    } catch (error) {
      updateSelfUpdate(deps.dataDir, (state) => { state.pending = null; });
      staged = null;
      hold();
      throw error;
    } finally {
      unlock();
    }
    say(`${staged.version} is in place; starting again on it`);
    restarting = true;
    deps.restart();
    return LOOK_EVERY_MS;
  }

  function loop(delay: number) {
    setTimer(() => {
      tick().then(
        (next) => loop(next + (next >= LOOK_EVERY_MS ? Math.floor(random() * 10 * 60_000) : 0)),
        (error: unknown) => { staged = null; say(`the update did not install: ${cause(error)}`); loop(LOOK_EVERY_MS); },
      );
    }, delay);
  }

  return {
    tick,
    start() {
      // a test feed may also ask for an early first look, never the real one
      const early = deps.env.TAKO_RELEASE_FEED ? Number(deps.env.TAKO_AUTO_UPDATE_FIRST_LOOK_MS) : NaN;
      loop(Number.isFinite(early) && early >= 0 ? early : FIRST_LOOK_MS + Math.floor(random() * 2 * 60_000));
    },
    settle(selfTestOk: boolean): "kept" | "rolled_back" | null {
      const pending = readSelfUpdate(deps.dataDir).pending;
      if (!pending) return null;
      if (pending.to !== deps.current) {
        updateSelfUpdate(deps.dataDir, (state) => { state.pending = null; });
        return null;
      }
      if (selfTestOk) {
        updateSelfUpdate(deps.dataDir, (state) => { state.pending = null; });
        say(`updated from ${pending.from} to ${pending.to}`);
        return "kept";
      }
      const where = npmInstallOf(deps.serverRoot, probes.platform);
      let back = false;
      try { back = where ? rollbackNpm(where) : false; } catch (error) { say(`going back to ${pending.from} failed: ${cause(error)}`); }
      updateSelfUpdate(deps.dataDir, (state) => { state.pending = null; state.refused.push(pending.to); });
      if (!back) { say(`${pending.to} failed its self-test and the previous version is not back in place`); return null; }
      say(`${pending.to} failed its self-test; going back to ${pending.from}`);
      restarting = true;
      deps.restart();
      return "rolled_back";
    },
  };
}
export type SelfUpdater = ReturnType<typeof createSelfUpdater>;

export function rollBackUnsettled(dataDir: string, serverRoot: string, platform: NodeJS.Platform, installed: (packageDir: string) => string | null, log: (line: string) => void): boolean {
  const pending = readSelfUpdate(dataDir).pending;
  const where = npmInstallOf(serverRoot, platform);
  if (!pending || !where || installed(where.packageDir) !== pending.to) return false;
  let back = false;
  try { back = rollbackNpm(where); } catch (error) { log(`update: going back to ${pending.from} failed: ${error instanceof Error ? error.message : String(error)}`); }
  updateSelfUpdate(dataDir, (state) => { state.pending = null; state.refused.push(pending.to); });
  if (back) log(`\nTako ${pending.to} stopped right after it started; going back to ${pending.from}…`);
  return back;
}

export async function rollBackForServe(dataDir: string, serverRoot: string): Promise<boolean> {
  return rollBackUnsettled(dataDir, serverRoot, process.platform, installedVersion, (line) => console.log(line));
}
