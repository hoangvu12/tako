import type { LocaleKey } from "@/locales";
import type { IconName } from "../Icon";

export const CATEGORIES = [
  "communication", "productivity", "code", "design", "data", "sales",
  "marketing", "finance", "research", "support", "ai", "credentials", "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, LocaleKey> = {
  credentials: "connectApps.category.credentials",
  productivity: "connectApps.category.productivity",
  communication: "connectApps.category.communication",
  design: "connectApps.category.design",
  code: "connectApps.category.code",
  data: "connectApps.category.data",
  sales: "connectApps.category.sales",
  marketing: "connectApps.category.marketing",
  finance: "connectApps.category.finance",
  research: "connectApps.category.research",
  support: "connectApps.category.support",
  ai: "connectApps.category.ai",
  other: "connectApps.category.other",
};

const CATEGORY_WORDS: ReadonlyArray<[Category, RegExp]> = [
  ["credentials", /password|credential|login|vault|secret|identity/],
  ["sales", /sales|crm|lead/],
  ["support", /support|help ?desk|ticket|customer service/],
  ["finance", /financ|payment|accounting|billing|invoice|bank|commerce|checkout|tax|fundrais/],
  ["ai", /artificial intelligence|\bai\b|model context protocol|\bmcp\b|\bmodels?\b|agent|chatbot|assistant|transcri/],
  ["marketing", /marketing|social|advertis|\bads\b|seo|content|url shortener|review/],
  ["data", /analytic|\bdata\b|metric|business intelligence|\bbi\b|scrap|browser|places|weather|internet of things/],
  ["design", /design|creative|canvas|whiteboard|image|photo|video|audio|media|website|app builder/],
  ["code", /develop|code|engineer|devops|infrastructure|cloud|hosting|database|monitor|\bapi\b|it operations/],
  ["communication", /communicat|e-?mail|\bmail|chat|messag|meeting|inbox|calendar|schedul|phone|sms|conferenc|webinar|notification|call|event/],
  ["research", /research|search|science|news|knowledge|education|course|legal/],
  ["productivity", /productiv|file|document|storage|project|task|note|office|automation|workflow|spreadsheet|form|survey|signature|time tracking|bookmark|collaborat|human resources|\bhr\b|recruit|contact|product management/],
];

/** The Grok category a dusk bot catalog category belongs to, or null when none fits. */
export function grokCategory(name: string): Category | null {
  const normalized = name.trim().toLowerCase().replace(/&/g, " and ");
  return CATEGORY_WORDS.find(([, words]) => words.test(normalized))?.[0] ?? null;
}

/** A catalog app's categories, or Other when none fits, so every app is listed under some category. */
export function grokCategories(names: readonly string[] | undefined): Category[] {
  const found = [...new Set((names ?? []).flatMap((name) => grokCategory(name) ?? []))];
  return found.length ? found : ["other"];
}

export type AppKind = "app" | "remote" | "native" | "hosted" | "logins" | "token" | "custom";

/** Apps from a provider's catalog, as opposed to dusk bot's own cards. */
export const fromCatalog = (entry: Pick<AppEntry, "kind">): boolean => entry.kind === "app" || entry.kind === "remote";

export interface AppIcon {
  logo?: string | null;
  domain?: string | null;
  image?: string;
  /** A bare mark set inside the tile instead of filling it. */
  padded?: boolean;
  glyph?: { name: IconName; paint: string };
}

/** One app the window lists, whichever system connects it. */
export interface AppEntry {
  id: string;
  kind: AppKind;
  label: string;
  description: string;
  categories: Category[];
  icon: AppIcon;
  website?: string;
  /** Words besides the label that find it. */
  keywords?: string;
  app?: string;
  /** The same app's own MCP server, from the directory: another way in. */
  remote?: string;
  aliases?: string[];
  ownCardInOneClick?: boolean;
}

export type Connection = "connected" | "disconnected" | "unknown";

export function categoryCounts(entries: readonly AppEntry[]): Array<{ category: Category; count: number }> {
  return CATEGORIES
    .map((category) => ({ category, count: entries.filter((entry) => entry.categories.includes(category)).length }))
    .filter(({ count }) => count > 0);
}

/** The apps most people connect first, by any of their ids. */
export const POPULAR_APPS = [
  "gmail", "googlecalendar", "googledrive", "slack", "github", "notion", "googledocs", "googlesheets",
  "outlook", "linear", "figma", "zoom", "dropbox", "jira", "hubspot", "asana", "trello", "discord",
  "bitwarden", "lastpass", "dashlane",
] as const;

/** The apps that reach a mailbox, whatever their own words say: a search for "mail" finds them, before the long tail. */
export const MAIL_APPS: ReadonlySet<string> = new Set(["imap", "smtp", "outlook"]);

/** Where an app stands among the popular ones, or Infinity. */
export function popularity(entry: Pick<AppEntry, "id" | "app" | "remote" | "aliases">): number {
  const ids = [entry.id, entry.app, entry.remote, ...(entry.aliases ?? [])].filter(Boolean).map((id) => id!.toLowerCase());
  const at = Math.min(...ids.map((id) => (POPULAR_APPS as readonly string[]).indexOf(id)).filter((index) => index >= 0));
  return Number.isFinite(at) ? at : Infinity;
}

export const byPopularity = (list: readonly AppEntry[]): AppEntry[] => list
  .map((entry, index) => ({ entry, index, rank: popularity(entry) }))
  .sort((a, b) => a.rank - b.rank || a.index - b.index)
  .map(({ entry }) => entry);

/** dusk bot's own apps lead their category, then the catalog's popular apps, then the rest in its order. */
export function inCategory(entries: readonly AppEntry[], category: Category): AppEntry[] {
  const members = entries.filter((entry) => entry.categories.includes(category));
  return [...members.filter((entry) => !fromCatalog(entry)), ...byPopularity(members.filter(fromCatalog))];
}

/** How well `query` names `text`: 0 starts it, 1 starts a word, 2 is inside it, 3 is its letters in order, null misses.
 * `scattered: false` stops at 2: a long text holds almost any query's letters in order. */
export function matchRank(text: string, query: string, scattered = true): number | null {
  const haystack = text.toLowerCase();
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  if (haystack.startsWith(needle)) return 0;
  const at = haystack.indexOf(needle);
  if (at > 0) return /[\s\-_.(/]/.test(haystack[at - 1]!) ? 1 : 2;
  if (!scattered) return null;
  let from = 0;
  for (const letter of needle) {
    if (letter === " ") continue;
    from = haystack.indexOf(letter, from);
    if (from < 0) return null;
    from += 1;
  }
  return 3;
}

export function searchApps(entries: readonly AppEntry[], query: string): AppEntry[] {
  const wanted = query.trim().toLowerCase();
  const hits = entries.flatMap((entry, index) => {
    const byName = matchRank(entry.label, wanted, false) ?? matchRank(entry.keywords ?? "", wanted, false);
    const rank = byName ?? matchRank(entry.description, wanted, false);
    if (rank === null) return [];
    const tier = entry.label.toLowerCase() === wanted ? 0 : byName !== null ? 1 : 2;
    return [{ entry, index, rank, tier, lead: popularity(entry) !== Infinity || entry.kind === "native" || MAIL_APPS.has(entry.id) ? 0 : 1 }];
  });
  if (!hits.length) return entries.filter((entry) => matchRank(entry.label, wanted) !== null);
  return hits
    .sort((a, b) => a.tier - b.tier || a.lead - b.lead || a.rank - b.rank || a.index - b.index)
    .map(({ entry }) => entry);
}
