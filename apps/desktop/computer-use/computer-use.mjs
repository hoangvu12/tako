import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, powerMonitor } from "electron";

import { COMPUTER_USE_STOPPED } from "../desktop-commands.mjs";
import { showInUseBar } from "./bar.mjs";
import { startGuard } from "./guard.mjs";

const program = (name) => (app.isPackaged ? path.join(process.resourcesPath, `${name}.exe`) : fileURLToPath(new URL(`../../../dist-native/${name}/${name}.exe`, import.meta.url)));
const STOP_GUARD = program("stop-guard");
const AGENT_DESKTOP = program("agent-desktop");
const isSupported = process.platform === "win32" && existsSync(STOP_GUARD) && existsSync(AGENT_DESKTOP);

/** For the server's start: the program bots control this computer with, where the app can show and stop them. */
export const agentDesktopEnv = isSupported ? { DUSK_AGENT_DESKTOP_PATH: AGENT_DESKTOP } : {};

const isLocked = () => powerMonitor.getSystemIdleState(1) === "locked";

function createComputerUse({ prefs, server, log }) {
  const working = new Map();
  const stoppedTurns = new Map();
  const calls = new Map();
  let use = null;
  let lastGuardGone = Promise.resolve();

  const tellServer = (chats) => { try { server()?.postMessage({ type: COMPUTER_USE_STOPPED, chats }); } catch {} };

  function startUse() {
    const closing = new AbortController();
    const guard = startGuard({
      file: STOP_GUARD,
      programs: [AGENT_DESKTOP],
      onOver(by) {
        const chats = [...working.keys()];
        for (const [chat, { turn }] of working) stoppedTurns.set(chat, turn);
        working.clear();
        finish();
        log(`computer use: stopped (${by})`);
        tellServer(chats);
      },
    });
    const bar = showInUseBar({
      signal: closing.signal, language: () => prefs().language() || app.getLocale(), onPlaced: guard.barAt,
      onStop: () => { if (use?.guard === guard) guard.stop(); },
    }).catch((error) => {
      if (closing.signal.aborted) return null;
      log(`computer use: no bar (${error.message})`);
      guard.stop();
      return null;
    });
    function finish() {
      use = null;
      lastGuardGone = guard.gone;
      closing.abort(new Error("Nobody uses this computer any more."));
      void bar.then((shown) => shown?.close());
    }
    return { guard, bar, finish };
  }

  const sayWho = async ({ bar }) => {
    const shown = await bar;
    const bots = new Map([...working.values()].map(({ bot }) => [bot.id, bot]));
    if (bots.size > 0) shown?.say([...bots.values()]);
    return shown;
  };
  const stop = () => use?.guard.stop();
  powerMonitor.on("lock-screen", stop);
  powerMonitor.on("suspend", stop);

  return {
    stop,
    quit() {
      tellServer([...working.keys()]);
      stop();
    },
    state: () => ({ unavailable: isLocked() ? "locked" : null }),
    async begin({ call, chat, turn, bot, real }) {
      await lastGuardGone;
      if (stoppedTurns.get(chat) === turn) return "stopped";
      if (isLocked()) return "locked";
      stoppedTurns.delete(chat);
      working.set(chat, { turn, bot });
      use ??= startUse();
      const { guard } = use;
      const bar = await sayWho(use);
      const { id, answer } = await guard.begin(real);
      if (answer !== "go") return answer;
      if (real) bar.letClicksThrough(true);
      calls.set(call, { guard, bar, id, real });
      return answer;
    },
    async end({ call, stays }) {
      const { guard, bar, id, real } = calls.get(call);
      calls.delete(call);
      if (real) bar.letClicksThrough(false);
      await guard.end(id, stays);
    },
    done({ chat }) {
      stoppedTurns.delete(chat);
      if (!working.delete(chat)) return;
      if (working.size > 0) return void sayWho(use);
      use.guard.leave();
      use.finish();
    },
  };
}

/** `stop` is for the end of the server's process, whose bots nobody else would stop. `quit` is for the app's end, before it
 * ends the server, which still has to write down that these chats are asked again. */
export function addComputerUse(commands, deps) {
  let computerUse = null;
  const ready = () => (computerUse ??= createComputerUse(deps));
  if (isSupported) for (const action of ["state", "begin", "end", "done"]) commands.add(`computer-use/${action}`, (input) => ready()[action](input));
  return { stop: () => computerUse?.stop(), quit: () => computerUse?.quit() };
}
