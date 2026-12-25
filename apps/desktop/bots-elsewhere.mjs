import { BACKGROUND_HEADERS } from "./cloud-power.mjs";

/**
 * @param {any[]} environments
 * @returns {{ id: string, name: string }[]}
 */
export function placesElsewhere(environments) {
  return environments
    .filter((entry) => entry?.kind === "remote" && typeof entry.id === "string" && typeof entry.origin === "string" && typeof entry.name === "string" && entry.name.trim())
    .map((entry) => ({ id: entry.id, name: entry.name.trim().slice(0, 80) }));
}

/** The person's own bots in a JSON answer of GET /api/bots: tako, the helper every place gets, and bots off the sidebar
 * don't count. Null for anything else. */
export function ownBotCount(body) {
  return Array.isArray(body?.bots) ? body.bots.filter((bot) => bot && typeof bot === "object" && !bot.defaultBot && !bot.hidden).length : null;
}

/**
 * @param {{ places: Array<{ id: string, origin: string }>, fetch: (url: string, init?: RequestInit) => Promise<Response>,
 *   headers?: Record<string, string>, timeoutMs?: number }} input
 * @returns {Promise<Record<string, number>>}
 */
export async function readBotCounts({ places, fetch, headers = BACKGROUND_HEADERS, timeoutMs = 8_000 }) {
  const counts = {};
  await Promise.all(places.filter((place) => typeof place?.origin === "string").map(async (place) => {
    try {
      const response = await fetch(`${place.origin}/api/bots?messages=0`, { headers, credentials: "include", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
      const count = response?.ok ? ownBotCount(await response.json().catch(() => null)) : null;
      if (count !== null) counts[place.id] = count;
    } catch { /* unreachable or signed out: no count */ }
  }));
  return counts;
}

export function placesChosenStore(file) {
  let known = null;
  return {
    chosen() {
      if (known === null) { try { known = file.read()?.chosen === true; } catch { known = false; } }
      return known;
    },
    choose() {
      if (known === true) return;
      known = true;
      try { file.write({ chosen: true }); } catch { /* kept for this run */ }
    },
  };
}

/**
 * @param {{ ipcMain: any, guard: (channel: string, handler: Function) => Function, places: () => ReturnType<typeof placesElsewhere>,
 *   open: (id: string) => unknown, counts: () => Promise<Record<string, number>>, chosen: ReturnType<typeof placesChosenStore>,
 *   log?: (line: string) => void }} deps
 */
export function installBotsElsewhere({ ipcMain, guard, places, open, counts, chosen, log = () => {} }) {
  ipcMain.handle("elsewhere:state", guard("elsewhere:state", () => ({ places: places(), chosen: chosen.chosen() })));
  ipcMain.handle("elsewhere:open", guard("elsewhere:open", async (_event, id) => {
    if (typeof id !== "string" || !places().some((place) => place.id === id)) return false;
    try {
      const opened = (await open(id)) !== false;
      if (opened) chosen.choose();
      return opened;
    } catch (error) { log(`bots elsewhere: ${error?.message ?? error}`); return false; }
  }));
  ipcMain.handle("elsewhere:stay", guard("elsewhere:stay", () => { chosen.choose(); return true; }));
  ipcMain.handle("elsewhere:counts", guard("elsewhere:counts", () => counts().catch(() => ({}))));
}
