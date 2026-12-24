import path from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "electron";

import { showInUseBar } from "./bar.mjs";
import { startGuard } from "./guard.mjs";

const GUARD = "stop-guard.exe";
const guardFile = () => (app.isPackaged ? path.join(process.resourcesPath, GUARD) : fileURLToPath(new URL(`../../../dist-native/stop-guard/${GUARD}`, import.meta.url)));

export function addComputerUse(commands, { programs, onStopped, log }) {
  const working = new Map();
  const stoppedTurns = new Map();
  const calls = new Map();
  let use = null;
  let lastGuardGone = Promise.resolve();

  function startUse() {
    const closing = new AbortController();
    const guard = startGuard({
      file: guardFile(),
      programs,
      onOver(by) {
        const chats = [...working.keys()];
        for (const [chat, { turn }] of working) stoppedTurns.set(chat, turn);
        working.clear();
        finish();
        log(`computer use: stopped (${by})`);
        onStopped({ chats });
      },
    });
    const bar = showInUseBar({ signal: closing.signal, onStop: () => { if (use?.guard === guard) guard.stop(); }, onPlaced: guard.barAt }).catch((error) => {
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

  async function begin({ call, chat, turn, bot, real }) {
    await lastGuardGone;
    if (stoppedTurns.get(chat) === turn) return "stopped";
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
  }

  async function end({ call, stays = false }) {
    const { guard, bar, id, real } = calls.get(call);
    calls.delete(call);
    if (real) bar.letClicksThrough(false);
    await guard.end(id, stays);
  }

  function done({ chat }) {
    stoppedTurns.delete(chat);
    if (!working.delete(chat)) return;
    if (working.size > 0) return void sayWho(use);
    use.guard.leave();
    use.finish();
  }

  for (const [action, run] of Object.entries({ begin, end, done })) commands.add(`computer-use/${action}`, run);
  return { stop: () => use?.guard.stop() };
}
