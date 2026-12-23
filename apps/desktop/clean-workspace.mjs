// Security: the move's code knows one server, this computer's own copy. A top-up, a send or a lift pointed at the clean
// workspace would upload it over the person's server or report a freeze lifted that wasn't, so while the clean workspace runs
// `realCopy` answers only what the copy's own files can say, and refuses the rest; `holding` brings the copy back first for
// the two things that must reach it (lifting the freeze, forgetting the copy).
import nodeFs from "node:fs";
import path from "node:path";

import { WELCOME_VERSION } from "./onboarding-record.mjs";

/** This first conversation stays quiet: no corner notices until a reply, no spotlights (apps/web/src/lib/onboarding.ts MET_CHIEF_HINT). */
const QUIET_HINT = "met-chief-v1";
const NO_MOVE_POPUP = "grok-move-2026-11";
const CLEAN = "clean-workspace";

export const cleanWorkspaceDir = (dataDir) => `${dataDir}-clean`;

/** A clean workspace's first config: never the new-user setup, which would read as the person's bots being gone. Connecting
 * an AI isn't part of this: the page's line offers it while none works (HomeLine). */
export function cleanWorkspaceConfig(language = null, now = new Date()) {
  return { ...(typeof language === "string" && language ? { language } : {}), onboarding: { completedAt: now.toISOString(), version: WELCOME_VERSION, hintsSeen: [QUIET_HINT, NO_MOVE_POPUP] } };
}

export function createCleanWorkspace({ dataDir, running, swap, allowed = () => true, log = () => {}, fs = nodeFs }) {
  const folder = () => cleanWorkspaceDir(dataDir());
  const active = () => running() === folder();
  let held = 0, swapping = false;
  /** This computer's own copy is the server that answers now: not the clean workspace, and not on its way between them. */
  const ownCopy = () => !active() && !swapping;
  let queue = Promise.resolve();
  /** One swap at a time: a second would stop the server the first just started. */
  const inTurn = (work) => {
    const turn = queue.then(work, work);
    queue = turn.catch(() => {});
    return turn;
  };
  const readOwn = (name) => { try { return fs.readFileSync(path.join(dataDir(), name), "utf8"); } catch { return null; } };

  function seed(dir) {
    fs.mkdirSync(dir, { recursive: true });
    let language = null;
    try { language = JSON.parse(readOwn("config.json") ?? "{}")?.language ?? null; } catch {}
    try { fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify(cleanWorkspaceConfig(language)), { mode: 0o600, flag: "wx" }); }
    catch (error) { if (error?.code !== "EEXIST") throw error; }
  }
  async function swapTo(dir) {
    swapping = true;
    const done = await swap(dir).catch((error) => ({ ok: false, error })).finally(() => { swapping = false; });
    if (done?.ok !== true) { log(`clean workspace: could not start on ${dir} (${done?.error?.message ?? done?.error ?? "no answer"})`); return false; }
    return true;
  }
  /** The frozen copy's server again; true once it is the one running. */
  const leave = () => inTurn(() => (active() ? swapTo(dataDir()) : true));
  /** This computer's freeze marker, as the frozen copy's own server would say it. */
  function marker() {
    const text = readOwn("moved.json");
    if (text === null) return { frozen: false };
    let saved = null;
    try { saved = JSON.parse(text); } catch {}
    return { frozen: true, ...(typeof saved?.cloud === "string" ? { cloud: saved.cloud } : {}), ...(typeof saved?.place === "string" ? { place: saved.place } : {}) };
  }

  return {
    active,
    ownCopy,
    marker,
    showable: () => active() || !marker().frozen,
    /** Opens the clean workspace; true once it runs. False when it can't, and the window says why as before. A named local
     * environment the person chose is no frozen copy, so it stays. */
    enter: () => inTurn(async () => {
      if (active()) return true;
      if (!allowed() || held > 0) return false;
      if (running() !== dataDir()) return true;
      try { seed(folder()); } catch (error) { log(`clean workspace: could not set it up (${error?.message ?? error})`); return false; }
      return swapTo(folder());
    }),
    leave,
    /** The folder this computer's server starts on once a finished move to a server of the person's own froze its copy
     * (the marker names that server): the clean workspace, so the frozen copy never runs, and so never changes, until it is
     * moved back. Any other freeze starts on the copy as before, as does a clean workspace that can't be set up. */
    startFolder() {
      if (typeof marker().place !== "string") return dataDir();
      try { seed(folder()); return folder(); } catch (error) { log(`clean workspace: could not set it up (${error?.message ?? error})`); return dataDir(); }
    },
    /** Runs `work` on this computer's own copy, its server back first, and nothing opens the clean workspace meanwhile. */
    async holding(work) {
      held++;
      try {
        if (!(await leave())) throw new Error("Takodachi on this computer could not go back to its own copy yet.");
        return await work();
      } finally { held--; }
    },
    /** `request` (this computer's server) as the move may use it: while the clean workspace runs, what the frozen copy's own
     * files say, and everything else refused. */
    realCopy(request) {
      return async (route, init) => {
        if (ownCopy()) return request(route, init);
        if ((init?.method ?? "GET").toUpperCase() === "GET") {
          if (route === "/api/move/freeze") return Response.json(marker());
          if (route === "/.well-known/duskbot/environment") {
            const id = readOwn("environment-id")?.trim();
            return Response.json(id ? { environmentId: id } : {});
          }
        }
        throw Object.assign(new Error("This computer's own copy isn't running."), { code: CLEAN });
      };
    },
  };
}
