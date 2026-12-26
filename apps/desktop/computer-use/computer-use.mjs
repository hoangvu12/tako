import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, nativeImage, powerMonitor, screen } from "electron";

import { COMPUTER_USE_STOPPED } from "../desktop-commands.mjs";
import { showInUseBar } from "./bar.mjs";
import { startGuard } from "./guard.mjs";
import { openMouse } from "./mouse.mjs";

const program = (name) => (app.isPackaged ? path.join(process.resourcesPath, `${name}.exe`) : fileURLToPath(new URL(`../../../dist-native/${name}/${name}.exe`, import.meta.url)));
const STOP_GUARD = program("stop-guard");
const AGENT_DESKTOP = program("agent-desktop");
const canShowAndStopBots = process.platform === "win32" && existsSync(STOP_GUARD) && existsSync(AGENT_DESKTOP);

export const agentDesktopEnv = canShowAndStopBots ? { TAKO_AGENT_DESKTOP_PATH: AGENT_DESKTOP } : {};

const CARD_PICTURE = { width: 352, jpegQuality: 70 };

const isLocked = () => powerMonitor.getSystemIdleState(1) === "locked";

function onItsDisplay({ x, y }) {
  const { id, bounds } = screen.getDisplayNearestPoint(screen.screenToDipPoint({ x, y }));
  const area = screen.dipToScreenRect(null, bounds);
  return { display: String(id), x: x - area.x, y: y - area.y };
}

const NEWS_OF_GUARD = { esc: "pressed", bar: "pressed", keyboard: "used", mouse: "used", alone: "failed" };

function createComputerUse({ prefs, server, log }) {
  const working = new Map();
  const stoppedTurns = new Map();
  const calls = new Map();
  let use = null;
  let lastGuardGone = Promise.resolve();

  const tellServer = (chats, why) => { try { server()?.postMessage({ type: COMPUTER_USE_STOPPED, chats, why }); } catch {} };

  const botsHere = () => [...new Map([...working.values()].map(({ bot }) => [bot.id, bot])).values()];

  function startUse() {
    const closing = new AbortController();
    const mice = new Map();
    const guard = startGuard({
      file: STOP_GUARD,
      appPid: process.pid,
      programs: [AGENT_DESKTOP],
      onWindow(news) { for (const opening of mice.values()) opening.then((mouse) => mouse.windowChanged(news), () => {}); },
      onOver(news) {
        const why = NEWS_OF_GUARD[news] ?? news;
        const chats = [...working.keys()];
        for (const [chat, { turn }] of working) stoppedTurns.set(chat, { turn, why });
        working.clear();
        finish();
        log(`computer use: stopped (${news})`);
        tellServer(chats, why);
      },
    });
    const bar = showInUseBar({
      signal: closing.signal, language: () => prefs().language() || app.getLocale(), onPlaced: guard.barAt,
      onStop: () => { if (use?.guard === guard) guard.stop("pressed"); },
      onGone: () => { if (use?.guard === guard) guard.stop("failed"); },
    }).catch((error) => {
      if (closing.signal.aborted) return null;
      log(`computer use: no bar (${error.message})`);
      guard.stop("failed");
      return null;
    });
    function mouseOf(bot) {
      const opening = mice.get(bot.id) ?? openMouse({ color: bot.color, signal: closing.signal });
      mice.set(bot.id, opening);
      return opening;
    }
    async function point(bot, spot, phase) {
      try { (await mouseOf(bot)).point(spot, { phase, name: botsHere().length > 1 ? bot.name : "" }); } catch (error) {
        mice.delete(bot.id);
        if (!closing.signal.aborted) log(`computer use: no mouse (${error.message})`);
      }
    }
    function finish() {
      use = null;
      lastGuardGone = guard.gone;
      closing.abort(new Error("Nobody uses this computer any more."));
      void bar.then((shown) => shown?.close());
    }
    return { guard, bar, mouseOf, point, finish };
  }

  const sayWho = async ({ bar }) => {
    const shown = await bar;
    const bots = botsHere();
    if (bots.length > 0) shown?.say(bots);
    return shown;
  };
  const stop = (why) => use?.guard.stop(why);
  powerMonitor.on("lock-screen", () => stop("locked"));
  powerMonitor.on("suspend", () => stop("asleep"));

  return {
    serverExited: () => stop("app-closed"),
    stopBeforeServerEnds() {
      tellServer([...working.keys()], "app-closed");
      stop("app-closed");
    },
    state: () => ({ unavailable: isLocked() ? "locked" : null }),
    "small-picture": ({ picture }) => ({ jpeg: nativeImage.createFromBuffer(Buffer.from(picture, "base64")).resize({ width: CARD_PICTURE.width }).toJPEG(CARD_PICTURE.jpegQuality).toString("base64") }),
    "default-browser": () => app.getApplicationInfoForProtocol("https://").then(({ path: program }) => ({ program }), () => ({ program: null })),
    async begin({ call, chat, turn, bot, real, targets }) {
      await lastGuardGone;
      const stopped = stoppedTurns.get(chat);
      if (stopped?.turn === turn) return { stopped: stopped.why };
      if (isLocked()) return "locked";
      stoppedTurns.delete(chat);
      working.set(chat, { turn, bot });
      use ??= startUse();
      const { guard, mouseOf, point } = use;
      const bar = await sayWho(use);
      const { id, answer } = await guard.begin(real, targets);
      if (answer === "stopped") return { stopped: stoppedTurns.get(chat).why };
      if (answer !== "go") return answer;
      mouseOf(bot).catch(() => {});
      if (real) bar.letClicksThrough(true);
      calls.set(call, { guard, bar, id, real, bot, point });
      return answer;
    },
    async point({ call, phase, ...place }) {
      const at = calls.get(call);
      const spot = await at?.guard.find(place);
      if (!spot) return null;
      void at.point(at.bot, spot, phase);
      return spot.isCovered && !at.real ? null : onItsDisplay(spot);
    },
    async end({ call, stays }) {
      const { guard, bar, id, real } = calls.get(call);
      calls.delete(call);
      if (real) bar.letClicksThrough(false);
      return guard.end(id, stays);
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

export function addComputerUse(commands, deps) {
  let computerUse = null;
  const ready = () => (computerUse ??= createComputerUse(deps));
  if (canShowAndStopBots) for (const action of ["state", "small-picture", "default-browser", "begin", "point", "end", "done"]) commands.add(`computer-use/${action}`, (input) => ready()[action](input));
  return { serverExited: () => computerUse?.serverExited(), appQuits: () => computerUse?.stopBeforeServerEnds() };
}
