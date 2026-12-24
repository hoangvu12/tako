import type { ReactNode } from "react";
import { childThreads } from "@/lib/child-threads";
import { useComputerInUse } from "@/lib/computer-in-use";
import { configOf, THIS_DEVICE, useDeviceFacts } from "@/lib/device-facts";
import { filePreviewKind, isHtmlFile } from "@/lib/file-preview-kind";
import { t } from "@/lib/i18n";
import { localizedTaskTitle } from "@/lib/task-title";
import { emptyRightSide, openTabs, tabOfWork } from "@/state/right-side";
import { hasOwnBrowser, hasOwnComputer } from "@/lib/place";
import { useStore, visibleMessages, type Bot } from "@/state/store";
import { collectMessageFiles, splitMessageAttachments } from "../AttachmentGallery";
import { BotAvatar } from "../Avatar";
import { kindOf, tabId, type SideTab } from "./tab-kinds";

interface Offer { tab: SideTab; note?: string }

export function OfferRow({ kind, icon, title, note, disabled, onClick }: { kind: SideTab["kind"]; icon: ReactNode; title: string; note?: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" data-side-offer={kind} disabled={disabled} onClick={onClick}
      className="flex h-14 w-full cursor-pointer items-center gap-3 rounded-[14px] px-3 text-start text-ink hover:bg-ink/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-default disabled:text-ink-secondary disabled:hover:bg-transparent">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-ink/[0.06]">{icon}</span>
      <span dir="auto" className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5">{title}</span>
      {note && <span className="shrink-0 text-[13px] leading-[18px] text-ink-secondary">{note}</span>}
    </button>
  );
}

function OfferRows({ bot, offers }: { bot: Bot; offers: Offer[] }) {
  const { state, dispatch } = useStore();
  const open = new Set(openTabs(state.rightSide ?? emptyRightSide, bot.id).map(tabId));
  const rows = new Map(offers.map((offer) => [tabId(offer.tab), offer] as const).filter(([id]) => !open.has(id)));
  return [...rows].reverse().map(([id, { tab, note }]) => {
    const Icon = kindOf(tab).icon(tab);
    const face = "botId" in tab ? state.bots.find((one) => one.id === tab.botId) : undefined;
    return (
      <OfferRow key={id} kind={tab.kind} title={kindOf(tab).title(tab, bot)} note={note} onClick={() => dispatch({ type: "openTab", tab })}
        icon={typeof Icon !== "string" ? <Icon size={16} aria-hidden="true" /> : face && <BotAvatar bot={face} state="idle" size={22} animated={false} />} />
    );
  });
}

export function DesignOffers({ bot }: { bot: Bot }) {
  return <OfferRows bot={bot} offers={visibleMessages(bot).flatMap(({ design }) => design
    ? { tab: { kind: "design", botId: design.botId, designId: design.designId, name: design.name }, note: t("side.offer.design") } : [])} />;
}

export function DocumentOffers({ bot }: { bot: Bot }) {
  return <OfferRows bot={bot} offers={visibleMessages(bot).flatMap(({ document }) => document
    ? { tab: { kind: "document", botId: document.botId, documentId: document.id, name: document.title }, note: t("side.offer.document") } : [])} />;
}

export function FileOffers({ bot }: { bot: Bot }) {
  return <OfferRows bot={bot} offers={visibleMessages(bot).filter(({ role, kind }) => role === "bot" && kind === "text").flatMap((message) => {
    const { files, images } = splitMessageAttachments(message.attachments);
    return [...files, ...collectMessageFiles(message.text ?? "", [...images, ...files.map(({ path }) => path)])]
      .filter(({ name }) => filePreviewKind(name))
      .map(({ path, name }): Offer => ({
        tab: { kind: "file", threadId: bot.threadId, messageId: message.id, path, name },
        note: t(isHtmlFile(name) ? "side.offer.webPage" : "side.offer.file"),
      }));
  })} />;
}

export function HelperOffers({ bot }: { bot: Bot }) {
  const { state } = useStore();
  return <OfferRows bot={bot} offers={childThreads(state.bots, bot.threadId).map(({ bot: helper, task }) => ({
    tab: { kind: "helper", botId: helper.id, threadId: task.threadId, name: localizedTaskTitle(task.title) }, note: t("side.offer.helper"),
  }))} />;
}

export function BrowserOffers({ bot }: { bot: Bot }) {
  const { state } = useStore();
  useDeviceFacts(bot.device?.id ?? THIS_DEVICE);
  const using = useComputerInUse(bot);
  return !using && hasOwnBrowser(bot, configOf(bot, state.config)) && <OfferRows bot={bot} offers={[{ tab: { kind: "browser", botId: bot.id } }]} />;
}

export function ComputerOffers({ bot }: { bot: Bot }) {
  const { state } = useStore();
  useDeviceFacts(bot.device?.id ?? THIS_DEVICE);
  const using = useComputerInUse(bot);
  if (using) return <OfferRows bot={bot} offers={[{ tab: tabOfWork(state.rightSide ?? emptyRightSide, bot.id), note: using.name }]} />;
  return hasOwnComputer(bot, configOf(bot, state.config)) && <OfferRows bot={bot} offers={[{ tab: { kind: "computer", botId: bot.id, wake: true } }]} />;
}
