// This computer's page with no bots of its own, while the person's live somewhere else (the server they moved to, or one
// they linked): the page says where they are and opens that place, never a blank first run.
import { BACKGROUND_HEADERS } from "./cloud-power.mjs";

/**
 * The places that hold the person's bots, the likeliest first: the server they moved to, then the others; one that went missing comes last.
 * @param {{ environments?: any[], moved?: { id: string, origin: string } | null }} where
 * @returns {{ id: string, name: string, why: "moved" | "server" }[]}
 */
export function placesElsewhere({ environments = [], moved = null }) {
  const why = (entry) => (moved && (entry.id === moved.id || entry.origin === moved.origin) ? "moved" : "server");
  return environments
    .filter((entry) => entry?.kind === "remote" && typeof entry.id === "string" && typeof entry.origin === "string" && typeof entry.name === "string" && entry.name.trim())
    .map((entry, index) => ({ id: entry.id, name: entry.name.trim().slice(0, 80), why: why(entry), index, missing: entry.missing === true }))
    .sort((a, b) => Number(a.missing) - Number(b.missing) || Number(b.why === "moved") - Number(a.why === "moved") || a.index - b.index)
    .map(({ id, name, why: reason }) => ({ id, name, why: reason }));
}

/** The person's own bots in a JSON answer of GET /api/bots: dusk, the helper every place gets, and bots off the sidebar
 * don't count. Null for anything else. */
export function ownBotCount(body) {
  return Array.isArray(body?.bots) ? body.bots.filter((bot) => bot && typeof bot === "object" && !bot.defaultBot && !bot.hidden).length : null;
}

/**
 * How many bots each saved place has, asked as the signed-in person with main's own session. A place that can't say is left out rather than guessed.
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

/**
 * Whether the person has picked where this app opens at least once: a place, or this computer itself. Until then this
 * computer's empty page offers the places; after, it never stands in the way again.
 * @param {{ read: () => any, write: (value: any) => void }} file
 */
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
  // answered once the switch is over: a page still there to hear it was not taken anywhere, so it shows itself again,
  // and one that was never hears it, so this computer's own page never shows in between. false: the place didn't open
  // (unknown, unreachable, or the switch said no), so the page can say so under its row.
  ipcMain.handle("elsewhere:open", guard("elsewhere:open", async (_event, id) => {
    if (typeof id !== "string" || !places().some((place) => place.id === id)) return false;
    try {
      const opened = (await open(id)) !== false;
      if (opened) chosen.choose();
      return opened;
    } catch (error) { log(`bots elsewhere: ${error?.message ?? error}`); return false; }
  }));
  // this computer, picked on the page itself: it opens here from now on and the page stops offering the places
  ipcMain.handle("elsewhere:stay", guard("elsewhere:stay", () => { chosen.choose(); return true; }));
  ipcMain.handle("elsewhere:counts", guard("elsewhere:counts", () => counts().catch(() => ({}))));
}
