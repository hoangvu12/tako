// The list of places (Settings, the sidebar's place button, the window's own chrome rail page, chrome-rail.mjs) and its ＋:
// main builds the list, says who may read it, and does what a circle or ＋ asks through main's own switch and dialogs.
//
// Security: the list carries names, colours and states, never an address, and goes only to this app's own pages. No
// server's page reads it: a server the person connected by hand runs a page anyone may have written, and would learn the
// names of the person's other places. A circle names a saved place by its id; main opens or removes only an id it listed itself.
import environments from "./environments.cjs";
import { placeLook } from "./place-look.mjs";

export const RAIL_MIN_PLACES = 2;

/** One place as a circle: what it is, its colour and whether it is the one on screen. */
function circle(entry, kind, activeId) {
  const { name, color, swatch } = placeLook(entry);
  return { id: entry.id, name, color, kind, paint: { swatch }, ...(entry.id === activeId ? { active: true } : {}) };
}

/**
 * This computer (unless `home`: its bots live on a server of the person's own), then each server; none with fewer than two.
 * @param {{ saved: { environments: any[], activeId: string }, home?: string | null, offers?: (entry: any) => boolean }} input
 */
export function railPlaces({ saved, home = null, offers = () => false }) {
  const servers = saved.environments.filter(entry => entry.kind !== "local" && entry.origin)
    .map(entry => ({ ...circle(entry, "server", saved.activeId), forget: true, ...(offers(entry) ? { makeHome: true } : {}) }));
  const all = home ? servers : [circle(environments.savedPlace(saved, environments.LOCAL_ID), "computer", saved.activeId), ...servers];
  return all.length < RAIL_MIN_PLACES ? [] : all;
}

const plain = value => (typeof value === "string" ? value : "");
const CHOICES = Object.freeze(["link", "address"]);

export function installCloudRail({ ipcMain, guard, trusted, lists = trusted, places, open, add, targets, makeHome, forget }) {
  let sent = "";
  const allowed = (channel, handler) => guard((event, ...args) => {
    if (!trusted(event)) throw new Error(`${channel} is only available in this app's window`);
    return handler(event, ...args);
  });
  const handle = (channel, handler) => ipcMain.handle(channel, allowed(channel, handler));
  const listed = (channel, handler) => ipcMain.handle(channel, guard((event, ...args) => {
    if (!lists(event)) throw new Error(`${channel} is only available in this app's window`);
    return handler(event, ...args);
  }));
  ipcMain.handle("workspaces:places", guard((event) => (lists(event) ? { places: places(), add: add.choices() }
    : { places: [], add: { link: false, address: false } })));
  // This computer is the one place every page of the window may ask for, the rail's list or not: a server's
  // page has no list (above), so without this its Settings had no way back here. It names nothing and reads nothing.
  const openPlace = id => {
    if (plain(id) === environments.LOCAL_ID) return open(environments.LOCAL_ID);
    const place = places().find(entry => entry.id === plain(id));
    if (!place) throw new Error("That place isn't here any more.");
    return open(place.id);
  };
  ipcMain.handle("workspaces:open", guard((event, id) => {
    if (plain(id) !== environments.LOCAL_ID && !lists(event)) throw new Error("workspaces:open is only available in this app's window");
    return openPlace(id);
  }));
  // Remove from list, from a circle's menu (the page asked the person first): only a server main listed.
  const removePlace = async id => {
    const place = places().find(entry => entry.id === plain(id) && entry.forget);
    if (!place) throw new Error("That place isn't here any more.");
    return { outcome: (await forget(place.id)) === false ? "failed" : "removed" };
  };
  listed("workspaces:remove", (_event, id) => removePlace(id));
  // Make … my home, from a circle's menu: only a server main listed with it, by main's own word for it.
  listed("workspaces:make-home", (_event, id) => {
    const place = places().find(entry => entry.id === plain(id) && entry.makeHome);
    if (!place) throw new Error("That server can't be your bots' home now.");
    return makeHome(place.id);
  });
  // A link pasted on ＋'s sheet goes to main's own Connect dialog, which checks it and names its host before connecting.
  // This computer's own page adds too: its add-a-server sheet (the Server menu's Connect to a server…) has no rail to ask.
  handle("workspaces:add", (_event, choice, link) => {
    if (!CHOICES.includes(choice) || !add.choices()[choice]) throw new Error("That isn't something to add here.");
    const pasted = choice === "link" ? plain(link).trim().slice(0, 4096) : "";
    return pasted ? add.run(choice, pasted) : add.run(choice);
  });
  return {
    openPlace,
    removePlace,
    /** The places changed: the rail's page and the window's page read them again (a signal only, never
     * the list). */
    changed() {
      const key = JSON.stringify([places(), add.choices()]);
      if (key === sent) return;
      sent = key;
      for (const target of targets()) if (target && !target.isDestroyed()) target.send("workspaces:changed");
    },
  };
}
