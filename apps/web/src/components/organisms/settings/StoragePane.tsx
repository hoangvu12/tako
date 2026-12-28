import { useRef, useState, type ReactNode } from "react";

import { ChevronDown, ChevronRight } from "@/icons";
import { botBytes, filesKey, formatSize, isSized, type BotFiles, type BotFilesChat, type BotFilesRefusal } from "@/lib/bot-files";
import { cn } from "@/lib/cn";
import { isAsking, partAge } from "@/lib/device-parts";
import { activeLocale, t } from "@/lib/i18n";
import { useHeldList, useKeptOrder, useLastOrder } from "@/lib/kept-rows";
import { MASCOT_INK } from "@/lib/mascot";
import { friendlyError } from "@/lib/plain-error";
import { localizedRelativeTime } from "@/lib/relative-time";
import { ApiError } from "@/state/api";
import { useBotFiles, useChatFolders, type ChatFolders } from "@/state/server-data/storage";
import { useStore, type Bot } from "@/state/store";
import { AdminOnly } from "./AdminOnly";
import { AttachmentStorageSettings } from "./AttachmentStorageSettings";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Button } from "@/components/atoms/Button";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { DevicesHeard } from "@/components/organisms/computers/DevicesHeard";
import { HeldPlaces } from "@/components/molecules/HeldPlaces";
import { Card as RowsCard, NoteRow, RowText, rowCls } from "@/components/molecules/ListRows";
import { NotRefreshed } from "@/components/molecules/NotRefreshed";
import { MissingDevicesRow } from "@/components/molecules/MissingDevicesLine";
import { OffWhen } from "@/components/organisms/app-frame/OfflineDevice";
import { useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";
import { SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { EmptyNote } from "@/components/molecules/TakoPicture";
import { LoadFailedRow } from "@/components/molecules/LoadFailedRow";

const CHATS_SHOWN = 3;
const REMOVED_BOT_INK = "color-mix(in srgb, var(--color-ink) 35%, transparent)";
const rowButtonFocusCls = "outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";
const trackCls = "flex h-2 gap-0.5 overflow-hidden rounded-full bg-ink/[0.06]";
const sizeCls = "min-w-[4.5rem] shrink-0 text-end text-[13px] leading-[18px] tabular-nums";
const actionSlotCls = "flex min-w-24 shrink-0 items-center justify-end";
const arrowSlotCls = "flex min-w-3 shrink-0 items-center justify-end";
const trailingCls = "flex shrink-0 items-center gap-2";
const nestedRowCls = cn(rowCls, "ps-[calc(var(--row-x,8px)+24px+var(--row-gap,8px))]");

type Target = { bot: BotFiles; chat: BotFilesChat };

function revealBridge(): ((path: string) => void) | undefined {
  const reveal = typeof window === "undefined" ? undefined : window.takoDesktop?.revealInFolder;
  return reveal ? (path) => void reveal(path) : undefined;
}

function refusalLine(error: Error, botName: string | undefined): string | undefined {
  const code = error instanceof ApiError ? (error.body?.code as BotFilesRefusal | undefined) : undefined;
  if (code === "missing") return undefined;
  if (code === "working") return botName ? t("storage.clean.working", { bot: botName }) : t("storage.clean.workingNoBot");
  if (code === "linked") return t("storage.clean.linked");
  if (code === "failed") return t("storage.clean.failed");
  return friendlyError(error);
}

function Size({ bytes, quiet = false }: { bytes: number | undefined; quiet?: boolean }) {
  return (
    <span data-storage-size="" className={cn(sizeCls, bytes === undefined || quiet ? "text-ink-secondary" : "text-ink")}>
      {bytes === undefined ? t("storage.measuring") : formatSize(bytes)}
    </span>
  );
}

function ShareBar({ bots, inkOf }: { bots: readonly BotFiles[]; inkOf: (bot: BotFiles) => string }) {
  const shown = bots.filter((bot) => botBytes(bot) > 0);
  return (
    <div aria-hidden="true" className={trackCls}>
      {shown.map((bot) => <span key={filesKey(bot)} className="min-w-0.5 basis-0" style={{ flexGrow: botBytes(bot), background: inkOf(bot) }} />)}
    </div>
  );
}

function WhatGoes({ target }: { target: Target }) {
  const contents = target.chat.contents;
  const botName = target.bot.name;
  const from = !botName ? t("storage.confirm.fromRemovedBot")
    : target.chat.title ? t("storage.confirm.from", { bot: botName, chat: target.chat.title })
      : t("storage.confirm.fromDeletedChat", { bot: botName });
  const stays = !botName ? null : target.chat.title ? t("storage.confirm.stays", { bot: botName }) : t("storage.confirm.memoryStays", { bot: botName });
  return (
    <>
      <p className="m-0">{from} {t("storage.confirm.noUndo")}</p>
      {contents && contents.items.length > 0 && (
        <>
          <p id="storage-what-goes" className="mb-1.5 mt-3 text-[12px] leading-4 text-ink-secondary">{t("storage.confirm.whatGoes")}</p>
          <ul aria-labelledby="storage-what-goes" className="m-0 flex list-none flex-col rounded-[10px] bg-ink/[0.0275] p-1">
            {contents.items.map((item) => (
              <li key={item.name} className="flex items-center gap-3 px-2 py-1 text-ink">
                <span className="min-w-0 flex-1 truncate" title={item.name}>{item.folder ? `${item.name}/` : item.name}</span>
                <span className="shrink-0 tabular-nums">{formatSize(item.bytes)}</span>
              </li>
            ))}
            {contents.otherCount > 0 && (
              <li className="flex items-center gap-3 px-2 py-1 text-ink">
                <span className="min-w-0 flex-1">{contents.otherCount === 1 ? t("storage.confirm.other.one") : t("storage.confirm.other", { count: contents.otherCount })}</span>
                <span className="shrink-0 tabular-nums">{formatSize(contents.otherBytes)}</span>
              </li>
            )}
          </ul>
        </>
      )}
      {stays && <p className="mb-0 mt-3">{stays}</p>}
    </>
  );
}

function ChatRow({ chat, justMeasured, cleaning, error, onClean }: { chat: BotFilesChat; justMeasured: boolean; cleaning: boolean; error: string | undefined; onClean: () => void }) {
  const when = localizedRelativeTime(chat.lastUsedAt, activeLocale(), useRelativeNow());
  const title = chat.title ?? t("storage.chat.deleted");
  return (
    <li data-storage-chat={chat.chatId}>
      <div className={nestedRowCls}>
        <RowText title={title} hint={chat.title ? t("storage.chat.lastUsed", { when }) : t("storage.chat.lastChanged", { when })} />
        <span className={trailingCls}>
          <Size bytes={chat.contents?.bytes} />
          <span className={actionSlotCls}>
            {cleaning ? <span className="text-[13px] leading-[18px] text-ink-secondary">{t("storage.clean.running")}</span>
              : chat.contents && (
                <Button size="row" disabled={!justMeasured} onClick={onClean} aria-label={t("storage.clean.label", { chat: title })}>{t("storage.clean")}</Button>
              )}
          </span>
        </span>
      </div>
      {error && <p role="alert" className="m-0 pb-1.5 pe-[var(--row-x,8px)] ps-[calc(var(--row-x,8px)+24px+var(--row-gap,8px))] text-[12px] leading-4 text-danger">{error}</p>}
    </li>
  );
}

function DeviceAndAge({ device, heardAt }: { device: string; heardAt: number | undefined }) {
  useRelativeNow();
  return heardAt === undefined ? t("storage.onDevice", { device }) : `${partAge(heardAt)} · ${device}`;
}

function BotRows({ bot, isCurrent, folders, onClean }: { bot: BotFiles; isCurrent: boolean; folders: ChatFolders; onClean: (target: Target) => void }) {
  const [all, setAll] = useState(false);
  const reveal = bot.device ? undefined : revealBridge();
  const chats = useKeptOrder(bot.chats, (chat) => chat.chatId);
  const folds = !all && chats.length > CHATS_SHOWN + 1;
  const top = folds ? chats.slice(0, CHATS_SHOWN) : chats;
  const rest = folds ? chats.slice(CHATS_SHOWN) : [];
  const restMeasured = rest.every((chat) => chat.contents);
  const row = (chat: BotFilesChat) => {
    const refused = folders.whyNotCleaned(bot, chat.chatId);
    return (
      <ChatRow key={chat.chatId} chat={chat} justMeasured={isCurrent && bot.partFrom === undefined && !chat.measuring} cleaning={folders.isCleaning(bot, chat.chatId)} error={refused ? refusalLine(refused, bot.name) : undefined} onClean={() => onClean({ bot, chat })} />
    );
  };
  const own = bot.ownFolder;
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {top.map(row)}
      {own && (
        <li data-storage-own="" className={nestedRowCls}>
          <RowText title={bot.name ? t("storage.own.title", { bot: bot.name }) : t("storage.own.titleRemoved")} hint={bot.name ? t("storage.own.hint", { bot: bot.name }) : undefined} />
          <span className={trailingCls}>
            <Size bytes={own.bytes} />
            <span className={actionSlotCls}>
              {reveal && <Button size="row" onClick={() => reveal(own.path)} aria-label={bot.name ? t("storage.own.open", { bot: bot.name }) : undefined}>{t("settings.s2.open")}</Button>}
            </span>
          </span>
        </li>
      )}
      {folds && (
        <li>
          <button type="button" data-storage-more="" onClick={() => setAll(true)} className={cn(nestedRowCls, rowButtonFocusCls, "w-full cursor-pointer text-start hover:bg-ink/[0.035]")}>
            <span className="min-w-0 flex-1 text-[13px] leading-[18px] text-ink-secondary">{t("storage.chats.more", { count: rest.length })}</span>
            <span className={trailingCls}>
              <Size bytes={restMeasured ? rest.reduce((sum, chat) => sum + (chat.contents?.bytes ?? 0), 0) : undefined} quiet />
              <span className={actionSlotCls}><ChevronRight size={14} aria-hidden="true" className="-me-0.5 text-ink-tertiary rtl:-scale-x-100" /></span>
            </span>
          </button>
        </li>
      )}
    </ul>
  );
}

function ScratchFiles({ bytes }: { bytes: number | undefined }) {
  return (
    <RowsCard label={t("storage.auto.title")}>
      <div className={rowCls}>
        <RowText title={t("storage.scratch.title")} hint={t("storage.scratch.hint")} />
        <span className={trailingCls}>
          <Size bytes={bytes} />
          <span className={arrowSlotCls} />
        </span>
      </div>
    </RowsCard>
  );
}

function BotFilesPage() {
  const { state } = useStore();
  const files = useBotFiles(), report = files.value;
  const folders = useChatFolders();
  const [wasAskedOnThisVisit, setWasAskedOnThisVisit] = useState(files.isNewest);
  if (files.isNewest && !wasAskedOnThisVisit) setWasAskedOnThisVisit(true);
  const [open, setOpen] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ target: Target; open: boolean } | null>(null);
  const [freed, setFreed] = useState("");
  const openedRow = useRef<HTMLButtonElement>(null);
  const reveal = revealBridge();
  const several = state.bots.some((bot) => bot.device);
  const asking = isAsking(report);
  const sized = report !== null && report.bots.every(isSized);
  const biggestFirst = [...report?.bots ?? []].sort((a, b) => botBytes(b) - botBytes(a));
  const lastOrder = useLastOrder("tako-storage-order", sized && !asking ? biggestFirst.map(filesKey) : null);
  const bots = useKeptOrder(biggestFirst, filesKey, sized ? [] : lastOrder);
  const { shows, places } = useHeldList("tako-storage-rows", {
    known: report !== null, asking, rows: bots.length, firstGuess: state.bots.filter((bot) => bot.messages.some((message) => message.role === "user")).length,
  });

  const botOf = (files: BotFiles): Bot | undefined => state.bots.find((bot) => bot.id === files.botId);
  const inkOf = (files: BotFiles) => { const bot = botOf(files); return bot ? MASCOT_INK[bot.color] ?? MASCOT_INK.blue : REMOVED_BOT_INK; };

  const clean = async ({ bot, chat }: Target) => {
    setFreed("");
    const cleaned = await folders.clean(bot, chat.chatId).catch(() => null);
    if (cleaned) setFreed(t("storage.clean.done", { size: formatSize(cleaned.freedBytes) }));
  };

  const status = <p role="status" data-storage-status="" className="sr-only">{freed}</p>;
  if (!report && files.failed) {
    return (
      <RowsCard label={t("storage.total.title")} data-settings-block="storage">
        <LoadFailedRow text={t("storage.failed")} onRetry={() => void files.askAgain()} />
      </RowsCard>
    );
  }

  const severalDevices = report?.missingDevices !== undefined;
  const totalBytes = bots.reduce((sum, bot) => sum + botBytes(bot), 0);
  const biggest = Math.max(1, ...bots.map(botBytes));
  const askedSize = formatSize(asked?.target.chat.contents?.bytes ?? 0);

  return (
    <>
      <RowsCard label={t("storage.total.title")} data-settings-block="storage" action={<><DevicesHeard of={report} /><NotRefreshed of={files} /></>}>
        <div className="flex flex-col gap-3 px-[var(--row-x,8px)] pb-2.5 pt-2">
          {!report ? <p role="status" className="m-0 text-[13px] leading-8 text-ink-secondary">{t("storage.loading")}</p> : (
            <div aria-busy={report.measuring || asking} className="flex items-center gap-2">
              <p className="m-0 flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                <span data-storage-total="" className="min-w-30 text-[26px] font-semibold leading-8 tracking-[-0.01em] tabular-nums text-ink">{formatSize(totalBytes)}</span>
                <span className="text-[13px] leading-[18px] text-ink-secondary">{report.measuring || asking ? t("storage.total.measuring") : t(severalDevices ? "storage.total.everywhere" : "storage.total.where")}</span>
              </p>
              {reveal && report.bots.length > 0 && <Button size="row" onClick={() => reveal(report.folder)}>{t(severalDevices ? "storage.total.openHere" : "storage.total.open")}</Button>}
            </div>
          )}
          <ShareBar bots={bots} inkOf={inkOf} />
        </div>
      </RowsCard>

      <RowsCard label={t("storage.bots.title")}>
        {shows === "checking" ? <NoteRow>{t("common.checking")}</NoteRow>
          : shows === "none" ? report?.missingDevices?.length ? <MissingDevicesRow devices={report.missingDevices} />
            : <EmptyNote tako={{ look: "plain", body: "tiny" }} title={t("storage.empty.title")} className="py-6">{t("storage.empty.hint")}</EmptyNote> : (
          <ul className="contents">
            {bots.map((one) => {
              const bot = botOf(one);
              const expanded = open === filesKey(one);
              const Chevron = expanded ? ChevronDown : ChevronRight;
              return (
                <li key={filesKey(one)} data-storage-bot={one.botId}>
                  <button type="button" ref={expanded ? openedRow : undefined} aria-expanded={expanded} onClick={() => setOpen(expanded ? null : filesKey(one))}
                    className={cn(rowCls, rowButtonFocusCls, "grid w-full cursor-pointer grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] gap-3 max-sm:grid-cols-[minmax(0,1fr)_auto] text-start text-[13px] leading-[18px] hover:bg-ink/[0.035]")}>
                    <span className="flex min-w-0 items-center gap-[var(--row-gap,8px)] text-ink">
                      {bot ? <BotAvatar bot={bot} state="idle" size={24} animated={false} /> : <span aria-hidden="true" className="size-6 shrink-0 rounded-full bg-ink/[0.08]" />}
                      <span className="min-w-0">
                        <span data-row-title="" className="block truncate">{one.name ?? t("storage.bot.removed")}</span>
                        {one.device && <span data-row-hint="" title={one.device.name} className="block truncate overflow-hidden! whitespace-nowrap! text-[12px] leading-4 text-ink-secondary">
                          <DeviceAndAge device={one.device.name} heardAt={one.partFrom} />
                        </span>}
                      </span>
                    </span>
                    <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-ink/[0.06] max-sm:hidden">
                      <span className="block h-full rounded-full" style={{ width: `${Math.max(2, (botBytes(one) / biggest) * 100)}%`, background: inkOf(one), opacity: 0.85 }} />
                    </span>
                    <span className={trailingCls}>
                      <Size bytes={isSized(one) ? botBytes(one) : undefined} />
                      <span className={arrowSlotCls}><Chevron size={14} aria-hidden="true" className="-me-0.5 text-ink-tertiary rtl:-scale-x-100" /></span>
                    </span>
                  </button>
                  {expanded && (
                    <OffWhen off={state.bots.some((other) => other.deviceOffline && other.device?.id === one.device?.id)}>
                      <BotRows bot={one} isCurrent={wasAskedOnThisVisit} folders={folders} onClean={(target) => setAsked({ target, open: true })} />
                    </OffWhen>
                  )}
                </li>
              );
            })}
            <HeldPlaces count={places} coming={!report || asking} twoLines={several} />
          </ul>
        )}
      </RowsCard>

      <ScratchFiles bytes={report?.scratchBytes} />
      {status}

      {asked && (
        <ConfirmDialog
          open={asked.open}
          title={t("storage.confirm.title", { size: askedSize })}
          body={<WhatGoes target={asked.target} />}
          confirmLabel={t("storage.confirm.delete", { size: askedSize })}
          returnFocusRef={openedRow}
          onCancel={() => setAsked({ target: asked.target, open: false })}
          onConfirm={() => { setAsked({ target: asked.target, open: false }); void clean(asked.target); }}
        />
      )}
    </>
  );
}

export function StoragePane(): ReactNode {
  return (
    <>
      <AdminOnly note="settings.adminOnly.storage"><BotFilesPage /></AdminOnly>
      <SettingsGroup label={t("settings.attachments.title")} block="attachments">
        <SettingsRows><AttachmentStorageSettings /></SettingsRows>
      </SettingsGroup>
    </>
  );
}
