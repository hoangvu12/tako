import type { ReactNode } from "react";
import { isHtmlFile } from "@/lib/file-preview-kind";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { DesignCardPayload } from "../../../../../../packages/shared/design/card";
import { Bell, Brain, ClipboardList, Clock, FileText, Globe, Inbox, LayoutGrid, ListChecks, Monitor, Palette, type GlyphIcon } from "@/icons";
import { lazyScreen, type LazyScreen } from "@/components/organisms/app-frame/lazy-screen";

export type DesignLook = Pick<DesignCardPayload, "revision" | "screens"> & { takesFocus: boolean };

interface TabContents {
  bot: Record<never, never>;
  inbox: Record<never, never>;
  tasks: Record<never, never>;
  browser: { botId: string };
  design: { botId: string; designId: string; name: string; look?: DesignLook };
  document: { botId: string; documentId: string; name: string };
  file: { threadId: string; messageId: string; path: string; name: string };
  card: { botId: string; threadId: string; messageId: string; itemId: string; name: string };
  helper: { botId: string; threadId: string; name: string };
  dm: { botId: string; withBotId: string; name: string };
  routine: { botId: string; routineId: string; name: string };
  followUp: { botId: string; waitId: string; name: string };
  checkIn: Record<never, never>;
  tellMe: Record<never, never>;
  keepingTrack: Record<never, never>;
  review: { botId: string };
  computer: { botId: string; wake?: true };
  screen: { deviceId: string; name: string };
}
export type TabKind = keyof TabContents;
export type TabOf<Kind extends TabKind> = { kind: Kind } & TabContents[Kind];
export type SideTab = { [Kind in TabKind]: TabOf<Kind> }[TabKind];

export const OFFER_GROUPS = ["chat", "bots", "devices", "new"] as const;

interface Kind<Tab> {
  belongsTo: "bot" | "app";
  expands: (tab: Tab) => boolean;
  icon: (tab: Tab) => GlyphIcon | "face" | "two-faces";
  title: (tab: Tab, bot: Bot | undefined) => string;
  identity: ReadonlyArray<keyof Tab & string>;
  named: boolean;
  Draw: ((props: { tab: Tab; bot: Bot | undefined }) => ReactNode) & { preload: () => Promise<unknown> };
  offers?: { under: (typeof OFFER_GROUPS)[number]; Rows: LazyScreen<{ bot: Bot }> };
}

type KindOf<Tab extends SideTab> = Tab extends TabOf<"bot"> ? Omit<Kind<SideTab>, "Draw"> : Kind<SideTab>;

const KINDS: { [K in Exclude<TabKind, "bot">]: Kind<TabOf<K>> } & { bot: Omit<Kind<TabOf<"bot">>, "Draw"> } = {
  bot: {
    belongsTo: "bot", expands: () => false, identity: [], named: false,
    icon: () => "face", title: (_, bot) => bot?.name ?? "",
  },
  design: {
    belongsTo: "bot", expands: () => true, identity: ["botId", "designId"], named: true,
    icon: () => Palette, title: ({ name }) => name,
    Draw: lazyScreen("DesignCanvas", async () => (await import("@/components/organisms/designs/DesignCanvas")).DesignCanvas),
    offers: { under: "chat", Rows: lazyScreen("DesignOffers", async () => (await import("./offers")).DesignOffers) },
  },
  file: {
    belongsTo: "bot", expands: ({ name }) => isHtmlFile(name), identity: ["threadId", "messageId", "path"], named: true,
    icon: ({ name }) => (isHtmlFile(name) ? Globe : FileText), title: ({ name }) => name,
    Draw: lazyScreen("FileTab", async () => (await import("@/components/organisms/documents/FileTab")).FileTab),
    offers: { under: "chat", Rows: lazyScreen("FileOffers", async () => (await import("./offers")).FileOffers) },
  },
  card: {
    belongsTo: "bot", expands: () => false, identity: ["botId", "threadId", "messageId", "itemId"], named: true,
    icon: () => LayoutGrid, title: ({ name }) => name,
    Draw: lazyScreen("CardTab", async () => (await import("./CardTab")).CardTab),
  },
  document: {
    belongsTo: "bot", expands: () => false, identity: ["botId", "documentId"], named: true,
    icon: () => FileText, title: ({ name }) => name,
    Draw: lazyScreen("DocumentTab", async () => (await import("@/components/organisms/documents/DocumentTab")).DocumentTab),
    offers: { under: "chat", Rows: lazyScreen("DocumentOffers", async () => (await import("./offers")).DocumentOffers) },
  },
  helper: {
    belongsTo: "bot", expands: () => false, identity: ["botId", "threadId"], named: true,
    icon: () => "face", title: ({ name }) => name,
    Draw: lazyScreen("HelperTab", async () => (await import("@/components/organisms/chat/HelperTab")).HelperTab),
  },
  dm: {
    belongsTo: "bot", expands: () => false, identity: ["botId", "withBotId"], named: true,
    icon: () => "two-faces", title: ({ name }) => name,
    Draw: lazyScreen("DmTab", async () => (await import("@/components/organisms/chat/DmTab")).DmTab),
  },
  routine: {
    belongsTo: "bot", expands: () => false, identity: ["botId", "routineId"], named: true,
    icon: () => Clock, title: ({ name }) => name || t("side.tab.routine"),
    Draw: lazyScreen("RoutineTab", async () => (await import("@/components/organisms/routines/RoutineTab")).RoutineTab),
  },
  followUp: {
    belongsTo: "bot", expands: () => false, identity: ["botId", "waitId"], named: true,
    icon: () => Clock, title: ({ name }) => name,
    Draw: lazyScreen("FollowUpTab", async () => (await import("@/components/organisms/routines/FollowUpTab")).FollowUpTab),
  },
  checkIn: {
    belongsTo: "bot", expands: () => false, identity: [], named: false,
    icon: () => Clock, title: () => t("checkIn.title"),
    Draw: lazyScreen("CheckInTab", async () => (await import("@/components/organisms/check-in/CheckInTab")).CheckInTab),
  },
  tellMe: {
    belongsTo: "bot", expands: () => false, identity: [], named: false,
    icon: () => Bell, title: () => t("checkIn.tell"),
    Draw: lazyScreen("TellMeTab", async () => (await import("@/components/organisms/check-in/TellMeTab")).TellMeTab),
  },
  keepingTrack: {
    belongsTo: "bot", expands: () => false, identity: [], named: false,
    icon: () => ClipboardList, title: () => t("checkIn.reads.promises"),
    Draw: lazyScreen("KeepingTrackTab", async () => (await import("@/components/organisms/check-in/KeepingTrackTab")).KeepingTrackTab),
  },
  review: {
    belongsTo: "bot", expands: () => false, identity: ["botId"], named: false,
    icon: () => Brain, title: () => t("reviewLearnings.title"),
    Draw: lazyScreen("ReviewLearningsTab", async () => (await import("@/components/organisms/review-learnings/ReviewLearningsTab")).ReviewLearningsTab),
  },
  browser: {
    belongsTo: "bot", expands: () => true, identity: ["botId"], named: false,
    icon: () => Globe, title: () => t("side.tab.browser"),
    Draw: lazyScreen("BrowserTab", async () => (await import("@/components/organisms/computers/BrowserTab")).BrowserTab),
    offers: { under: "new", Rows: lazyScreen("BrowserOffers", async () => (await import("./offers")).BrowserOffers) },
  },
  computer: {
    belongsTo: "bot", expands: () => true, identity: ["botId"], named: false,
    icon: () => Monitor, title: () => t("side.tab.computer"),
    Draw: lazyScreen("ComputerTab", async () => (await import("./ComputerTab")).ComputerTab),
    offers: { under: "chat", Rows: lazyScreen("ComputerOffers", async () => (await import("./offers")).ComputerOffers) },
  },
  screen: {
    belongsTo: "app", expands: () => true, identity: ["deviceId"], named: true,
    icon: () => Monitor, title: ({ name }) => name,
    Draw: lazyScreen("DeviceScreenTab", async () => (await import("@/components/organisms/computers/DeviceScreenTab")).DeviceScreenTab),
    offers: { under: "devices", Rows: lazyScreen("DeviceOffers", async () => (await import("@/components/organisms/computers/DeviceOffers")).DeviceOffers) },
  },
  inbox: {
    belongsTo: "app", expands: () => false, identity: [], named: false,
    icon: () => Inbox, title: () => t("inbox.panel.title"),
    Draw: lazyScreen("InboxPanel", async () => (await import("@/components/organisms/inbox/InboxPanel")).InboxPanel),
  },
  tasks: {
    belongsTo: "app", expands: () => false, identity: [], named: false,
    icon: () => ListChecks, title: () => t("side.tab.tasks"),
    Draw: lazyScreen("TasksTab", async () => (await import("@/components/organisms/tasks/TasksTab")).TasksTab),
    offers: { under: "bots", Rows: lazyScreen("TasksOffer", async () => (await import("@/components/organisms/tasks/TasksOffer")).TasksOffer) },
  },
};

export const kindOf = <Tab extends SideTab>(tab: Tab) => KINDS[tab.kind] as unknown as KindOf<Tab>;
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
