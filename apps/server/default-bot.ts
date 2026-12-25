import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import { serverLine } from "./server-lines.ts";
import { DEFAULT_BOT_COLOR, DEFAULT_BOT_NAME } from "../../packages/shared/default-bot.ts";
import { takeImportName } from "../../packages/shared/import-name.ts";
import type { BotRecord, Message, Store } from "./store.ts";

export type DefaultBotStore = Pick<Store, "bots" | "bot" | "createBot" | "patchBot" | "appendMessage" | "messagesFor" | "setChiefOfStaff">;

/** Where this place (key "") is recorded as having had its Tako, so one that is gone is never made twice. */
const LEDGER = "default-bot.json";

/** The colour a new install gave its Tako before Chrome, which an adopted Tako trades for Chrome. */
const STARTER_COLOR = "silver";

export const HELPER_ASKS = ["Help me plan my week", "Watch a price for me", "Research something for me"];

/** Why this helper may not be deleted or archived yet, or null: it stays while it is the Chief of Staff or its
 * place's only bot. */
export function defaultBotRefusal(bot: Pick<BotRecord, "id" | "name" | "defaultBot" | "chiefOfStaff">, bots: readonly Pick<BotRecord, "id" | "hidden" | "movedTo">[]): string | null {
  if (!bot.defaultBot) return null;
  if (bot.chiefOfStaff) return `${bot.name} is your Chief of Staff. Make another bot the Chief of Staff first.`;
  if (!bots.some((other) => other.id !== bot.id && !other.hidden && !other.movedTo)) return `${bot.name} is your only bot. Make another bot first, or choose Hide in its menu to take it off the sidebar.`;
  return null;
}

/** Why a PATCH may not change this bot so, or null. */
export function defaultBotPatchRefusal(bot: BotRecord | null, body: Record<string, unknown>, bots: readonly BotRecord[] = []): string | null {
  for (const key of ["sidebarHidden", "welcomed"]) if (body[key] !== undefined && typeof body[key] !== "boolean") return `${key} must be true or false`;
  if ((body.sidebarHidden !== undefined || body.welcomed !== undefined) && !bot?.defaultBot) return "Only your helper is hidden this way; archive or delete other bots.";
  if (body.hidden !== true || !bot?.defaultBot) return null;
  return defaultBotRefusal(body.chiefOfStaff === false ? { ...bot, chiefOfStaff: false } : bot, bots);
}

/** The English intro: who Tako is, what it does here, and what to start with, its options the first jobs. Clients that
 * know `helperIntro` say it in the viewer's own language. */
export function helperIntroMessage(bot: Pick<BotRecord, "name" | "chiefOfStaff">): Omit<Message, "id" | "at"> {
  // the Chief's own chat opens on one line and the first jobs, as the app shows it
  if (bot.chiefOfStaff) {
    const title = serverLine(undefined, "server.helperIntro.chiefTitle", { name: bot.name });
    const subtitle = serverLine(undefined, "server.helperIntro.start");
    return { role: "bot", kind: "options", text: `${title} ${subtitle}`, helperIntro: true, card: { title, subtitle, options: [...HELPER_ASKS], fixedOptions: true } };
  }
  const title = `Hi! I'm ${bot.name}, your helper for everything here.`;
  const subtitle = [
    "Ask me how to do anything here. I can set up bots, apps and routines with you, and keep an eye on your day.",
    serverLine(undefined, "server.helperIntro.start"),
  ].join(" ");
  return { role: "bot", kind: "options", text: `${title} ${subtitle}`, helperIntro: true, card: { title, subtitle, options: [...HELPER_ASKS], fixedOptions: true } };
}

function ledger(dataDir: string): Record<string, string> {
  const file = join(dataDir, LEDGER);
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { places?: unknown };
    return parsed.places && typeof parsed.places === "object" ? parsed.places as Record<string, string> : {};
  } catch {
    return {};
  }
}

function remember(dataDir: string, botId: string): void {
  if (ledger(dataDir)[""] === botId) return;
  writeFileAtomic(join(dataDir, LEDGER), JSON.stringify({ v: 1, places: { "": botId } }), { mode: 0o600 });
}

export function seededTako(bots: readonly BotRecord[]): BotRecord | undefined {
  const oldest = bots.reduce<BotRecord | undefined>((first, bot) => !first || bot.createdAt < first.createdAt ? bot : first, undefined);
  if (!oldest || oldest.hidden || oldest.movedTo || oldest.section?.trim() || oldest.installedPackage) return undefined;
  return oldest.name === DEFAULT_BOT_NAME || oldest.color === STARTER_COLOR ? oldest : undefined;
}

/** Puts the intro where its person sees it next: at the end of its open conversation. */
function introduce(store: DefaultBotStore, bot: BotRecord): void {
  store.appendMessage(bot.threadId, helperIntroMessage(bot));
}

export function createDefaultBot(store: DefaultBotStore, options: { chief?: (id: string) => void } = {}): BotRecord {
  const taken = new Set(store.bots.map((bot) => bot.name.trim().toLowerCase()));
  const created = store.createBot({
    name: takeImportName(DEFAULT_BOT_NAME, taken),
    color: DEFAULT_BOT_COLOR,
  }, { seedMessages: false });
  options.chief?.(created.id);
  const bot = store.patchBot(created.id, { defaultBot: {} }) ?? created;
  store.appendMessage(bot.threadId, helperIntroMessage(bot));
  return bot;
}

/** Makes sure this place has had its Tako once: the one it has, the new
 * install's own adopted, or a new one. A Tako that is gone is never made again. Two marked ones keep the oldest. A
 * place with no Chief of Staff at all gets Tako as its Chief, so someone keeps an eye on the day; one that has a
 * Chief keeps it. */

export function ensureDefaultBot(store: DefaultBotStore, options: { dataDir: string }): BotRecord | null {
  const marked = store.bots.filter((bot) => bot.defaultBot)
    .sort((a, b) => a.createdAt - b.createdAt);
  for (const extra of marked.slice(1)) store.patchBot(extra.id, { defaultBot: undefined, sidebarHidden: undefined });
  if (marked[0]) {
    remember(options.dataDir, marked[0].id);
    return marked[0];
  }
  if (Object.hasOwn(ledger(options.dataDir), "")) return null;
  const adoptable = seededTako(store.bots);
  const chief = !store.bots.some((bot) => bot.chiefOfStaff && !bot.hidden) ? (id: string) => store.setChiefOfStaff(id) : undefined;
  let bot: BotRecord;
  if (adoptable) {
    bot = store.patchBot(adoptable.id, { defaultBot: {}, ...(adoptable.color === STARTER_COLOR ? { color: DEFAULT_BOT_COLOR } : {}) }) ?? adoptable;
    chief?.(bot.id);
    introduce(store, bot);
  } else {
    bot = createDefaultBot(store, { chief });
  }
  remember(options.dataDir, bot.id);
  return bot;
}

/** A move brought this place's Tako from another computer: it becomes the one Tako here, and the one this place
 * had becomes an ordinary bot (retireUnusedStarter archives it when nobody used it). */
export function takeArrivingDefaultBot(store: Pick<Store, "bots" | "patchBot">, id: string): void {
  const arriving = store.bots.find((bot) => bot.id === id);
  if (!arriving) return;
  for (const bot of store.bots) {
    if (bot.id !== id && bot.defaultBot) store.patchBot(bot.id, { defaultBot: undefined, sidebarHidden: undefined });
  }
  if (!arriving.defaultBot) store.patchBot(id, { defaultBot: {} });
}

/** After a bot arrives by a move: the Tako this place made for itself (by id, from the ledger), once it is neither
 * the Tako nor the Chief and nobody has used it, is archived, so the move leaves one Tako and nothing of the
 * person's is lost. */
export function retireUnusedStarter(store: Pick<Store, "bot" | "patchBot" | "messagesFor">, dataDir: string): void {
  const own = ledger(dataDir)[""];
  const seed = own ? store.bot(own) : null;
  if (!seed || seed.defaultBot || seed.chiefOfStaff || seed.hidden) return;
  if (seed.soul?.trim() || seed.title || seed.description || seed.avatarUrl || (seed.tasks?.length ?? 1) > 1) return;
  if (store.messagesFor(seed.threadId).some((message) => message.role === "user")) return;
  store.patchBot(seed.id, { hidden: true, pinned: undefined });
}
