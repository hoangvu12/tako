import { loadOwnChromeProfileIds, saveConfig } from "./config.ts";
import type { BotRecord } from "./store.ts";

/** Bots that browsed in the person's own Chrome by a browser profile now work on this computer, in the browser the person
 * has open there. Without the app here no such Chrome could be used, and the profile is a plain one. */
export function moveToTheOpenBrowser(bots: BotRecord[]): boolean {
  const profiles = loadOwnChromeProfileIds();
  if (!profiles.size) return false;
  const theirs = process.env.TAKO_DESKTOP_PARENT === "1" ? bots.filter(({ browserProfile }) => browserProfile && profiles.has(browserProfile)) : [];
  for (const bot of theirs) {
    delete bot.browserProfile;
    if (bot.computer === undefined || bot.computer === "browser") bot.computer = "local";
    for (const task of bot.tasks ?? []) if (task.surface === "browser") task.surface = "local";
  }
  saveConfig({});
  return theirs.length > 0;
}
