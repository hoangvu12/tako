import type { ReactNode } from "react";
import { isHtmlFile } from "@/lib/file-preview-kind";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { DesignCardPayload } from "../../../../../packages/shared/design/card";
import { FileText, Globe, Inbox, Palette, type GlyphIcon } from "../../icons";
import { lazyScreen, type LazyScreen } from "../lazy-screen";

/** How a design was asked for: which revision, the screens to show first, and whether the keyboard goes with it. */
export type DesignLook = Pick<DesignCardPayload, "revision" | "screens"> & { takesFocus: boolean };

interface TabContents {
  bot: Record<never, never>;
  inbox: Record<never, never>;
  browser: { botId: string; threadId: string };
  design: { botId: string; designId: string; name: string; look?: DesignLook };
  document: { botId: string; documentId: string; name: string };
  file: { threadId: string; messageId: string; path: string; name: string };
  helper: { botId: string; threadId: string; name: string };
}
export type TabKind = keyof TabContents;
export type TabOf<Kind extends TabKind> = { kind: Kind } & TabContents[Kind];
export type SideTab = { [Kind in TabKind]: TabOf<Kind> }[TabKind];

/** The headings of the "+" page, in order. */
export const OFFER_GROUPS = ["chat", "devices", "new"] as const;

interface Kind<Tab> {
  /** A bot's tab stays with its bot. The app's own stays in front whichever bot is open. */
  belongsTo: "bot" | "app";
  size: "narrow" | "wide";
  expands: (tab: Tab) => boolean;
  icon: (tab: Tab) => GlyphIcon | "face";
  title: (tab: Tab, bot: Bot | undefined) => string;
  /** What brings the tab back after a restart. All but its name tell two tabs of a kind apart. */
  keeps: ReadonlyArray<keyof Tab & string>;
  Draw: ((props: { tab: Tab; bot: Bot }) => ReactNode) & { preload: () => Promise<unknown> };
  /** The rows of the "+" page that open a tab of this kind. */
  offers?: { under: (typeof OFFER_GROUPS)[number]; Rows: LazyScreen<{ bot: Bot }> };
}

const KINDS: { [K in TabKind]: Kind<TabOf<K>> } = {
  bot: {
    belongsTo: "bot", size: "narrow", expands: () => false, keeps: [],
    icon: () => "face", title: (_, bot) => bot?.name ?? "",
    Draw: lazyScreen("BotTab", async () => (await import("./BotTab")).BotTab),
  },
  design: {
    belongsTo: "bot", size: "wide", expands: () => true, keeps: ["botId", "designId", "name"],
    icon: () => Palette, title: ({ name }) => name,
    Draw: lazyScreen("DesignCanvas", async () => (await import("../designs/DesignCanvas")).DesignCanvas),
    offers: { under: "chat", Rows: lazyScreen("DesignOffers", async () => (await import("./offers")).DesignOffers) },
  },
  file: {
    belongsTo: "bot", size: "wide", expands: ({ name }) => isHtmlFile(name), keeps: ["threadId", "messageId", "path", "name"],
    icon: ({ name }) => (isHtmlFile(name) ? Globe : FileText), title: ({ name }) => name,
    Draw: lazyScreen("FileTab", async () => (await import("./FileTab")).FileTab),
    offers: { under: "chat", Rows: lazyScreen("FileOffers", async () => (await import("./offers")).FileOffers) },
  },
  document: {
    belongsTo: "bot", size: "wide", expands: () => false, keeps: ["botId", "documentId", "name"],
    icon: () => FileText, title: ({ name }) => name,
    Draw: lazyScreen("DocumentTab", async () => (await import("./DocumentTab")).DocumentTab),
    offers: { under: "chat", Rows: lazyScreen("DocumentOffers", async () => (await import("./offers")).DocumentOffers) },
  },
  helper: {
    belongsTo: "bot", size: "wide", expands: () => false, keeps: ["botId", "threadId", "name"],
    icon: () => "face", title: ({ name }) => name,
    Draw: lazyScreen("HelperTab", async () => (await import("./HelperTab")).HelperTab),
    offers: { under: "chat", Rows: lazyScreen("HelperOffers", async () => (await import("./offers")).HelperOffers) },
  },
  browser: {
    belongsTo: "bot", size: "wide", expands: () => true, keeps: ["botId", "threadId"],
    icon: () => Globe, title: () => t("side.tab.browser"),
    Draw: lazyScreen("BrowserTab", async () => (await import("./BrowserTab")).BrowserTab),
    offers: { under: "new", Rows: lazyScreen("BrowserOffers", async () => (await import("./offers")).BrowserOffers) },
  },
  inbox: {
    belongsTo: "app", size: "narrow", expands: () => false, keeps: [],
    icon: () => Inbox, title: () => t("inbox.panel.title"),
    Draw: lazyScreen("InboxPanel", async () => (await import("../inbox/InboxPanel")).InboxPanel),
  },
};

export const kindOf = (tab: SideTab): Kind<SideTab> => KINDS[tab.kind] as unknown as Kind<SideTab>;
export const BOT_TAB: SideTab = { kind: "bot" };

export const OFFERS = Object.values(KINDS).flatMap(({ offers }) => offers ?? []);

export function tabId(tab: SideTab): string {
  const fields: Partial<Record<string, unknown>> = tab;
  const keeps: readonly string[] = kindOf(tab).keeps;
  return [tab.kind, ...keeps.filter((field) => field !== "name").map((field) => fields[field])].join(" ");
}

/** A saved tab, unless its kind is unknown here or a field that brings it back is missing. */
export function restoredTab(saved: unknown): SideTab | null {
  const fields = saved as Partial<Record<string, unknown>> | null;
  const kind = fields?.kind;
  if (typeof kind !== "string" || !Object.hasOwn(KINDS, kind)) return null;
  const kept = KINDS[kind as TabKind].keeps.map((field) => [field, fields![field]] as const);
  return kept.every(([, value]) => typeof value === "string") ? { kind, ...Object.fromEntries(kept) } as SideTab : null;
}
