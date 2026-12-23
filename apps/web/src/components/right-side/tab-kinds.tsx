import type { ReactNode } from "react";
import { isHtmlFile } from "@/lib/file-preview-kind";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { DesignCardPayload } from "../../../../../packages/shared/design/card";
import { FileText, Globe, Inbox, ListChecks, Monitor, Palette, type GlyphIcon } from "../../icons";
import { lazyScreen, type LazyScreen } from "../lazy-screen";

export type DesignLook = Pick<DesignCardPayload, "revision" | "screens"> & { takesFocus: boolean };

interface TabContents {
  bot: Record<never, never>;
  inbox: Record<never, never>;
  tasks: Record<never, never>;
  browser: { botId: string };
  design: { botId: string; designId: string; name: string; look?: DesignLook };
  document: { botId: string; documentId: string; name: string };
  file: { threadId: string; messageId: string; path: string; name: string };
  helper: { botId: string; threadId: string; name: string };
  dm: { botId: string; withBotId: string; name: string };
  computer: { botId: string; wake?: true };
  screen: { deviceId: string; name: string };
}
export type TabKind = keyof TabContents;
export type TabOf<Kind extends TabKind> = { kind: Kind } & TabContents[Kind];
export type SideTab = { [Kind in TabKind]: TabOf<Kind> }[TabKind];

export const OFFER_GROUPS = ["chat", "bots", "devices", "new"] as const;

interface Kind<Tab> {
  belongsTo: "bot" | "app";
  size: "narrow" | "wide";
  expands: (tab: Tab) => boolean;
  icon: (tab: Tab) => GlyphIcon | "face" | "two-faces";
  title: (tab: Tab, bot: Bot | undefined) => string;
  identity: ReadonlyArray<keyof Tab & string>;
  named: boolean;
  Draw: ((props: { tab: Tab; bot: Bot | undefined }) => ReactNode) & { preload: () => Promise<unknown> };
  offers?: { under: (typeof OFFER_GROUPS)[number]; Rows: LazyScreen<{ bot: Bot }> };
}

const KINDS: { [K in TabKind]: Kind<TabOf<K>> } = {
  bot: {
    belongsTo: "bot", size: "narrow", expands: () => false, identity: [], named: false,
    icon: () => "face", title: (_, bot) => bot?.name ?? "",
    Draw: lazyScreen("BotTab", async () => (await import("./BotTab")).BotTab),
  },
  design: {
    belongsTo: "bot", size: "wide", expands: () => true, identity: ["botId", "designId"], named: true,
    icon: () => Palette, title: ({ name }) => name,
    Draw: lazyScreen("DesignCanvas", async () => (await import("../designs/DesignCanvas")).DesignCanvas),
    offers: { under: "chat", Rows: lazyScreen("DesignOffers", async () => (await import("./offers")).DesignOffers) },
  },
  file: {
    belongsTo: "bot", size: "wide", expands: ({ name }) => isHtmlFile(name), identity: ["threadId", "messageId", "path"], named: true,
    icon: ({ name }) => (isHtmlFile(name) ? Globe : FileText), title: ({ name }) => name,
    Draw: lazyScreen("FileTab", async () => (await import("./FileTab")).FileTab),
    offers: { under: "chat", Rows: lazyScreen("FileOffers", async () => (await import("./offers")).FileOffers) },
  },
  document: {
    belongsTo: "bot", size: "wide", expands: () => false, identity: ["botId", "documentId"], named: true,
    icon: () => FileText, title: ({ name }) => name,
    Draw: lazyScreen("DocumentTab", async () => (await import("./DocumentTab")).DocumentTab),
    offers: { under: "chat", Rows: lazyScreen("DocumentOffers", async () => (await import("./offers")).DocumentOffers) },
  },
  helper: {
    belongsTo: "bot", size: "wide", expands: () => false, identity: ["botId", "threadId"], named: true,
    icon: () => "face", title: ({ name }) => name,
    Draw: lazyScreen("HelperTab", async () => (await import("./HelperTab")).HelperTab),
    offers: { under: "chat", Rows: lazyScreen("HelperOffers", async () => (await import("./offers")).HelperOffers) },
  },
  dm: {
    belongsTo: "bot", size: "wide", expands: () => false, identity: ["botId", "withBotId"], named: true,
    icon: () => "two-faces", title: ({ name }) => name,
    Draw: lazyScreen("DmTab", async () => (await import("./DmTab")).DmTab),
  },
  browser: {
    belongsTo: "bot", size: "wide", expands: () => true, identity: ["botId"], named: false,
    icon: () => Globe, title: () => t("side.tab.browser"),
    Draw: lazyScreen("BrowserTab", async () => (await import("./BrowserTab")).BrowserTab),
    offers: { under: "new", Rows: lazyScreen("BrowserOffers", async () => (await import("./offers")).BrowserOffers) },
  },
  computer: {
    belongsTo: "bot", size: "wide", expands: () => true, identity: ["botId"], named: false,
    icon: () => Monitor, title: () => t("side.tab.computer"),
    Draw: lazyScreen("ComputerTab", async () => (await import("./ComputerTab")).ComputerTab),
    offers: { under: "chat", Rows: lazyScreen("ComputerOffers", async () => (await import("./offers")).ComputerOffers) },
  },
  screen: {
    belongsTo: "app", size: "wide", expands: () => true, identity: ["deviceId"], named: true,
    icon: () => Monitor, title: ({ name }) => name,
    Draw: lazyScreen("DeviceScreenTab", async () => (await import("../device-screen/DeviceScreenTab")).DeviceScreenTab),
    offers: { under: "devices", Rows: lazyScreen("DeviceOffers", async () => (await import("../device-screen/DeviceOffers")).DeviceOffers) },
  },
  inbox: {
    belongsTo: "app", size: "narrow", expands: () => false, identity: [], named: false,
    icon: () => Inbox, title: () => t("inbox.panel.title"),
    Draw: lazyScreen("InboxPanel", async () => (await import("../inbox/InboxPanel")).InboxPanel),
  },
  tasks: {
    belongsTo: "app", size: "wide", expands: () => false, identity: [], named: false,
    icon: () => ListChecks, title: () => t("side.tab.tasks"),
    Draw: lazyScreen("TasksTab", async () => (await import("../tasks/TasksTab")).TasksTab),
    offers: { under: "bots", Rows: lazyScreen("TasksOffer", async () => (await import("../tasks/TasksOffer")).TasksOffer) },
  },
};

export const kindOf = (tab: SideTab): Kind<SideTab> => KINDS[tab.kind] as unknown as Kind<SideTab>;
export const BOT_TAB: SideTab = { kind: "bot" };

export const OFFERS = Object.values(KINDS).flatMap(({ offers }) => offers ?? []);

export function tabId(tab: SideTab): string {
  const fields: Partial<Record<string, unknown>> = tab;
  return [tab.kind, ...kindOf(tab).identity.map((field) => fields[field])].join(" ");
}

export function restoredTab(saved: unknown): SideTab | null {
  const fields = saved as Partial<Record<string, unknown>> | null;
  const kind = fields?.kind;
  if (typeof kind !== "string" || !Object.hasOwn(KINDS, kind)) return null;
  const { identity, named } = KINDS[kind as TabKind];
  const kept = [...identity, ...(named ? ["name"] : [])].map((field) => [field, fields![field]] as const);
  return kept.every(([, value]) => typeof value === "string") ? { kind, ...Object.fromEntries(kept) } as SideTab : null;
}
