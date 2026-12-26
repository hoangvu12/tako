import { portTaken } from "./server-port.mjs";
import { UTILITY_NAMES } from "./utility-names.mjs";

export const DEV_OWN_SERVER = "TAKO_DEV_OWN_SERVER";
const QUICK_EXIT_MS = 10_000;
const MAX_QUICK_EXITS = 5;

export function devOwnServerWanted(env, packaged) {
  return !packaged && env[DEV_OWN_SERVER] === "1";
}

export function devServerConflictMessage(port) {
  return `127.0.0.1:${port} already has a server on it, most likely a separate \`pnpm dev:server\`. ` +
    "That server is not this app's own child, so bots can't use this computer's apps through it, and the app will not attach to it.\n\n" +
    "Stop it and run `pnpm dev:app` again, or keep it and use `pnpm dev:desktop` (bots can't use this computer's apps there).";
}

export function createDevServerChild({
  fork, entry, env, connectToApp, taken = portTaken, port, conflict = () => {}, gaveUp = () => {}, log = () => {},
  restartDelayMs = 1_000, stopTimeoutMs = 6_500, now = Date.now,
}) {
  let current = null;
  let exited = Promise.resolve();
  let stopping = false;
  let restartWanted = false;
  let quickExits = 0;
  let timer = null;

  const spawn = () => {
    timer = null;
    if (stopping) return;
    const proc = fork(entry, [], { env, stdio: "inherit", execArgv: ["--experimental-strip-types"], serviceName: UTILITY_NAMES.devServer });
    const startedAt = now();
    current = proc;
    let markExited;
    exited = new Promise((resolve) => { markExited = resolve; });
    proc.once("spawn", () => {
      log(`dev server pid=${proc.pid} port=${port}`);
      if (proc === current) connectToApp(proc);
    });
    proc.once("exit", (code) => {
      markExited();
      if (proc !== current) return;
      current = null;
      if (stopping) return;
      if (restartWanted) {
        restartWanted = false;
        quickExits = 0;
        spawn();
        return;
      }
      quickExits = now() - startedAt < QUICK_EXIT_MS ? quickExits + 1 : 0;
      log(`dev server exited code=${code}`);
      if (quickExits >= MAX_QUICK_EXITS) {
        gaveUp(quickExits);
        return;
      }
      timer = setTimeout(spawn, restartDelayMs);
    });
  };

  return Object.freeze({
    async start() {
      if (await taken(port)) {
        conflict(port);
        return false;
      }
      spawn();
      return true;
    },
    restart() {
      if (stopping) return;
      if (!current) {
        clearTimeout(timer);
        quickExits = 0;
        spawn();
        return;
      }
      restartWanted = true;
      current.kill();
    },
    async stop() {
      stopping = true;
      clearTimeout(timer);
      if (!current) return true;
      current.kill();
      let wait;
      const stopped = await Promise.race([
        exited.then(() => true),
        new Promise((resolve) => { wait = setTimeout(() => resolve(false), stopTimeoutMs); wait.unref?.(); }),
      ]);
      clearTimeout(wait);
      return stopped;
    },
  });
}

export function watchServerSource({ watch, dirs, restart, delayMs = 300 }) {
  let timer = null;
  const watchers = dirs.map((dir) => watch(dir, { recursive: true }, (_event, file) => {
    const name = String(file ?? "");
    if (!/\.(ts|mjs|js|json)$/.test(name) || /\.test\.|node-test/.test(name)) return;
    clearTimeout(timer);
    timer = setTimeout(restart, delayMs);
  }));
  return () => {
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}
