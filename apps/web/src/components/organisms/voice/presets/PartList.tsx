import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import type { WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { Check, HardDrive, Monitor, Phone, Smartphone } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { phoneApp } from "@/lib/store-app";
import { settingsAsSavedNow } from "@/state/server-data/voice";
import { useStore } from "@/state/store";
import { Icon } from "@/components/atoms/icons/Icon";
import { rowCls, rowEndCls, RowText, useSubPage } from "@/components/molecules/ListRows";
import { SettingRow } from "@/components/molecules/SettingsPrimitives";
import { useMenuMotion } from "@/components/molecules/MenuMotion";
import { useCloseWhenOff } from "@/components/organisms/app-frame/OfflineDevice";
import { secondLine, Warning } from "@/components/organisms/voice/choose/ModelRow";
import { ServiceLogo } from "@/components/organisms/voice/choose/ServiceLogo";
import { cancelDownload, downloadedSoFar, downloadModel, downloadSize, serviceName, useModelsOnThisComputer, type ModelOnThisComputer, type ServiceId } from "@/components/organisms/voice/choose/services";
import { servicePage } from "@/components/organisms/voice/choose/VoicePages";
import { languagesIn } from "./hearing-languages";
import type { MixOnTheWire } from "./HearsRow";
import {
  ALL_FOLDED, downloadWhatItMisses, fileToDownloadFor, forgetItWasRemoved, forgetThinkingThatLeft, idOf, isPicked, isSamePick, missesOnlyTheProgram, modelOnThisComputer, offersAsOnThisComputerNow, pickOf, programItMisses, readEveryModel, readsItsModelsWhenOpened,
  rowsOf, savePart, wasRemovedByThePerson,
  type ListedPart, type ListedRow, type Offer, type PartPick, type Picked, type ReadFromServices, type Unfolded,
} from "./part-list";
import { BUTTON_BESIDE_A_PILL, CalmUntilInUse, DownloadsWithThePagesOwnButton, PartRow, PartSize, partTitle, type AddKey } from "./PartRow";

const GAP = 4;
const WINDOW_EDGE = 8;
const PHONE_WIDTH = 640;
const TALLEST = 460;
const WIDTH = 440;
const ROWS_IN_VIEW_WHEN_ONE_OPENS = 3;
const SAME_AS_CALLS = "same-as-calls";
const THIS_PHONE = "this-phone";

const COLUMNS = "grid grid-cols-[24px_minmax(0,1fr)_auto_auto_12px] gap-x-2.5";
const ROW = cn(
  "relative col-span-full grid min-h-[36px] shrink-0 cursor-pointer select-none grid-cols-subgrid items-center py-1.5 outline-none",
  "before:pointer-events-none before:absolute before:inset-y-0 before:-inset-x-2 before:rounded-[10px] before:content-[''] data-highlighted:before:bg-ink/[0.06]",
);
const OWN_SERVER: ServiceId = "own-server";
const FADE_OVER_ITS_LAST_ROW = "pointer-events-none sticky -bottom-1.5 z-10 col-span-full -mx-3.5 -mt-9 h-9 rounded-b-2xl bg-linear-to-t from-menu to-transparent";
const AT_THE_END = "relative justify-self-end whitespace-nowrap text-ink-secondary";

const IN_ROW_BUTTON = "ui-button ui-button-pill relative h-6 min-h-6 justify-self-end px-2.5 text-[12px] leading-4";
const DownloadPill = ({ children }: { children: string }) => <span data-voice-part-list-download="" className={IN_ROW_BUTTON}>{children}</span>;
const Chevron = ({ open, dimmed = false }: { open: boolean; dimmed?: boolean }) => <Icon name={open ? "chevron-down" : "chevron-right"} size={10} className={cn("shrink-0 text-ink-secondary", dimmed && "opacity-50")} />;

function OnComputerState({ model }: { model: Extract<ListedRow, { kind: "on-computer" }>["model"] }) {
  const { bytes, state } = model.onComputer ?? { bytes: 0, state: { phase: "ready" as const } };
  if (state.phase === "ready") return <span className={AT_THE_END}>{t("voice.local.downloaded")}</span>;
  if (state.phase === "downloading") return <span className={cn(AT_THE_END, "tabular-nums")}>{downloadedSoFar(state.received, bytes)}</span>;
  return <DownloadPill>{t("voice.local.download")}</DownloadPill>;
}

function LanguageFileState({ state: { phase } }: Pick<ModelOnThisComputer, "state">) {
  if (phase === "ready") return <span className={AT_THE_END}>{t("voice.local.downloaded")}</span>;
  if (phase === "downloading") return <span data-voice-part-list-cancel="" className={IN_ROW_BUTTON}>{t("voice.key.cancel")}</span>;
  return <DownloadPill>{t(phase === "failed" ? "voice.parts.tryAgain" : "voice.parts.resume")}</DownloadPill>;
}

const opensOf = (row: ListedRow): boolean => row.kind === "add-language" || ((row.kind === "service" || row.kind === "on-computer") && row.opens);
const isOpen = (row: ListedRow): boolean => "open" in row && row.open;
const isWithin = (row: ListedRow, opener: string): boolean => idOf(row) === opener || idOf(row).startsWith(`${opener}/`);
const isStrayClick = (row: ListedRow, on: EventTarget): boolean => row.kind === "language-file" && row.file.state.phase === "downloading" && !(on instanceof Element && on.closest("[data-voice-part-list-cancel]"));

function RowBody({ row, reading }: { row: ListedRow; reading: boolean }) {
  if (row.kind === "on-computer") {
    const { line, onComputer } = row.model, size = onComputer && (row.opens || onComputer.state.phase !== "downloading") ? downloadSize(onComputer.bytes) : null;
    return (
      <>
        <span className="relative flex size-6 items-center justify-center"><Monitor size={14} className="text-ink-secondary" aria-hidden="true" /></span>
        <span className="relative min-w-0">
          <span className="flex items-center gap-x-2"><span className="min-w-0 truncate">{row.model.name}</span>{row.opens && <Chevron open={row.open} />}</span>
          {line && <span data-voice-part-list-hint="" className="block text-pretty text-[12px] leading-4 text-ink-secondary">{t(`voice.models.${line}`)}</span>}
        </span>
        <span data-voice-part-list-size="" className={cn(AT_THE_END, "tabular-nums", row.open && "max-sm:col-span-2")}>{size && row.opens ? t("voice.parts.sizePerLanguage", { size }) : size}</span>
        {!row.open && <OnComputerState model={row.model} />}
      </>
    );
  }
  if (row.kind === "language-file") {
    const { bytes, state } = row.file;
    return (
      <>
        <span className="relative col-start-2 min-w-0 text-pretty">{languagesIn(row.file, activeLocale())}</span>
        <span data-voice-part-list-size="" className={cn(AT_THE_END, "tabular-nums")}>{"received" in state ? downloadedSoFar(state.received, bytes) : downloadSize(bytes)}</span>
        <LanguageFileState state={state} />
      </>
    );
  }
  if (row.kind === "add-language") {
    return (
      <>
        <span className="relative col-start-2 flex min-w-0 items-center gap-x-2 text-ink-secondary"><span className="min-w-0 text-pretty">{t("voice.parts.addLanguage")}</span><Chevron open={row.open} /></span>
        <span className={cn(AT_THE_END, "col-span-2 tabular-nums")}>{t("voice.parts.languagesToPick", { count: String(row.count) })}</span>
      </>
    );
  }
  if (row.kind === "language") {
    return (
      <>
        <span className="relative col-start-2 min-w-0 text-pretty ps-3">{row.language.name}</span>
        <span data-voice-part-list-size="" className={cn(AT_THE_END, "tabular-nums")}>{downloadSize(row.language.file.bytes)}</span>
        <DownloadPill>{t("voice.local.download")}</DownloadPill>
      </>
    );
  }
  if (row.kind === "service") {
    return (
      <>
        <span className="relative"><ServiceLogo id={row.offer.from} size={16} /></span>
        <span className="relative col-span-3 flex min-w-0 items-center gap-x-2.5">
          <span className="flex min-w-0 flex-1 items-center gap-x-2 max-sm:flex-wrap">
            <span className="shrink-0">{serviceName(row.offer.from)}</span>
            {row.opens && <span className="flex shrink-0 sm:order-last"><Chevron open={row.open} dimmed={reading} /></span>}
            <span data-voice-part-list-model="" className="min-w-0 truncate text-ink-secondary max-sm:basis-full">{row.shows}</span>
          </span>
          <span data-voice-part-list-key="" className="shrink-0 whitespace-nowrap text-ink-secondary">{row.offer.from === OWN_SERVER ? null : t(row.offer.hasKey ? "voice.key.added" : "voice.key.add")}</span>
        </span>
      </>
    );
  }
  if (row.kind === "unread") {
    return (
      <>
        <span role="alert" className="relative col-span-2 col-start-2 min-w-0 text-pretty text-ink-secondary">{t("voice.models.unreadCalls")}</span>
        <span className={cn(AT_THE_END, "text-ink")}>{t("common.tryAgain")}</span>
      </>
    );
  }
  return (
    <>
      <span className="relative col-span-2 col-start-2 min-w-0 truncate">{row.model.name}</span>
      <span className={cn(AT_THE_END, "text-[12px] leading-4 text-ink-tertiary")}>{row.model.id === row.offer.recommended.id ? t("voice.models.recommended") : null}</span>
    </>
  );
}

const LIST_EDGE = 6;
interface Place { top?: number; bottom?: number; right: number; up: boolean; maxHeight: number }
const NOTHING_READ: ReadFromServices = { models: {}, unread: [] };

export interface FollowsCalls { picked: boolean; hears: string | undefined; onPick(): void }
export interface ThisPhone { picked: boolean; onPick(): void }
interface LanguageFiles { download(file: string): void; cancel(file: string): void }

export function PartList({ part, title, offers, picked, mark, value, followsCalls, thisPhone, languageFiles, onPick }: {
  part: ListedPart;
  title: string;
  offers: readonly Offer[];
  picked: Picked;
  mark: ReactNode;
  value: string;
  followsCalls?: FollowsCalls;
  thisPhone?: ThisPhone;
  languageFiles?: LanguageFiles;
  onPick(pick: PartPick): void;
}) {
  const [open, setOpen] = useState(false);
  const [unfolded, setUnfolded] = useState<Unfolded>(ALL_FOLDED);
  const [read, setRead] = useState(NOTHING_READ);
  const [reading, setReading] = useState<ServiceId | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [goesOnBelow, setGoesOnBelow] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const motion = useMenuMotion(open);

  const files = useModelsOnThisComputer(), here = { files, locale: activeLocale(), canDownload: languageFiles !== undefined };
  const { onComputer, services } = rowsOf(offers, picked, unfolded, read, here);
  const rows = [...onComputer, ...services];
  const ids = [...(followsCalls ? [SAME_AS_CALLS] : []), ...(thisPhone ? [THIS_PHONE] : []), ...rows.map(idOf)];
  const followsCallsNow = Boolean(followsCalls?.picked) && !thisPhone?.picked;
  const active = activeId === null ? -1 : ids.indexOf(activeId);
  const domId = (rowId: string) => `${id}-${rowId}`;
  const isPickedHere = (row: ListedRow) => !followsCalls?.picked && !thisPhone?.picked && isPicked(row, picked);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus({ preventScroll: true });
  };
  useCloseWhenOff(open, close);
  const show = () => {
    setUnfolded(ALL_FOLDED);
    const closed = rowsOf(offers, picked, ALL_FOLDED, read, here);
    const first = [...closed.onComputer, ...closed.services].find(isPickedHere) ?? (followsCalls ? undefined : closed.onComputer[0] ?? closed.services[0]);
    setActiveId(thisPhone?.picked ? THIS_PHONE : first ? idOf(first) : followsCalls ? SAME_AS_CALLS : null);
    setOpen(true);
  };

  const readModelsOf = async (offer: Offer) => {
    setReading(offer.from);
    const found = await readEveryModel(part, offer.from);
    setReading((now) => (now === offer.from ? null : now));
    setRead(({ models, unread }) => (found === "unread"
      ? { models, unread: [...unread.filter((one) => one !== offer.from), offer.from] }
      : { models: { ...models, [offer.from]: found }, unread: unread.filter((one) => one !== offer.from) }));
  };
  const unfoldModel = (row: ListedRow) => {
    setUnfolded({ row: idOf(row), addsLanguage: false });
    setActiveId(idOf(row));
  };
  const unfoldService = (offer: Offer) => {
    const toOpen = { row: offer.from, addsLanguage: false };
    setUnfolded(toOpen);
    const pickedHere = rowsOf(offers, picked, toOpen, read, here).services.find((row) => row.kind === "service-model" && isPicked(row, picked));
    setActiveId(pickedHere ? idOf(pickedHere) : offer.from);
    if (readsItsModelsWhenOpened(offer) && !read.models[offer.from]) void readModelsOf(offer);
  };
  const fold = () => {
    setActiveId(unfolded.row);
    setUnfolded(ALL_FOLDED);
  };
  const foldOrUnfoldLanguages = (row: ListedRow, addsLanguage: boolean) => {
    setUnfolded({ ...unfolded, addsLanguage });
    setActiveId(idOf(row));
  };
  const useFile = ({ id: file, state }: ModelOnThisComputer) => {
    if (state.phase === "downloading") languageFiles?.cancel(file);
    else if (state.phase !== "ready") languageFiles?.download(file);
  };
  const addLanguage = ({ offer, model, language: { file } }: Extract<ListedRow, { kind: "language" }>) => {
    languageFiles?.download(file.id);
    setUnfolded({ ...unfolded, addsLanguage: false });
    setActiveId(idOf({ kind: "language-file", offer, model, file }));
  };
  const choose = (row: ListedRow | undefined) => {
    if (!row) return;
    if (row.kind === "unread") return void readModelsOf(row.offer);
    if (row.kind === "service" && (row.opens || row.open)) return row.open ? fold() : unfoldService(row.offer);
    if (row.kind === "language-file") return useFile(row.file);
    if (row.kind === "add-language") return foldOrUnfoldLanguages(row, !row.open);
    if (row.kind === "language") return addLanguage(row);
    const isAlready = isPickedHere(row) && (!picked.model || isSamePick(pickOf(row), picked));
    if (row.kind === "on-computer" && row.opens) {
      if (row.open && isAlready) return fold();
      unfoldModel(row);
    } else close();
    if (!isAlready) onPick(pickOf(row));
  };
  const follow = () => {
    close();
    if (followsCalls && !followsCallsNow) followsCalls.onPick();
  };
  const hearOnThisPhone = () => {
    close();
    if (thisPhone && !thisPhone.picked) thisPhone.onPick();
  };
  const besideTheList = (rowId: string, isPickedOne: boolean, pickIt: () => void, icon: ReactNode, name: string, says: string | undefined) => (
    <div id={domId(rowId)} role="treeitem" aria-level={1} aria-selected={isPickedOne} data-voice-part-list-row={rowId} data-highlighted={activeId === rowId ? "" : undefined}
      onPointerMove={() => setActiveId(rowId)} onClick={pickIt} className={ROW}>
      <span className="relative flex size-6 items-center justify-center text-ink-secondary">{icon}</span>
      <span className="relative col-span-3 flex min-w-0 items-center gap-x-2 max-sm:flex-wrap">
        <span className="shrink-0">{name}</span>
        <span data-voice-part-list-model="" className="min-w-0 truncate text-ink-secondary">{says}</span>
      </span>
      {isPickedOne && <Check size={14} className="relative col-start-5 shrink-0 justify-self-end text-accent" aria-hidden="true" />}
    </div>
  );

  useLayoutEffect(() => {
    if (!open) { if (!motion.shown) setPlace(null); return; }
    if (!trigger.current) return;
    const button = trigger.current.getBoundingClientRect(), row = window.innerWidth < PHONE_WIDTH ? trigger.current.closest("[data-setting-row]")?.getBoundingClientRect() : undefined;
    const box = { top: Math.min(button.top, row?.top ?? button.top), bottom: Math.max(button.bottom, row?.bottom ?? button.bottom), right: button.right };
    const settings = trigger.current.closest('[role="dialog"]')?.getBoundingClientRect();
    const lowest = Math.min(window.innerHeight, settings?.bottom ?? Infinity), highest = Math.max(0, settings?.top ?? 0);
    const below = lowest - WINDOW_EDGE - box.bottom - GAP, above = box.top - GAP - WINDOW_EDGE - highest;
    const up = below < 220 && above > below;
    const right = Math.max(WINDOW_EDGE, Math.min(window.innerWidth - box.right, window.innerWidth - WINDOW_EDGE - Math.min(WIDTH, window.innerWidth - 2 * WINDOW_EDGE)));
    setPlace({ right, up, maxHeight: Math.min(TALLEST, up ? above : below), ...(up ? { bottom: window.innerHeight - box.top + GAP } : { top: box.bottom + GAP }) });
  }, [open, motion.shown]);

  const placed = place !== null;
  const seeWhetherItGoesOn = () => { const el = list.current; if (el) setGoesOnBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 4); };
  useEffect(() => { if (open && placed) list.current?.focus({ preventScroll: true }); }, [open, placed]);
  useLayoutEffect(() => {
    if (!open || !placed) return;
    const inView = (rowId: string | null | undefined) => {
      const row = rowId ? document.getElementById(`${id}-${rowId}`) : null, box = list.current?.getBoundingClientRect();
      if (!row || !box) return;
      const above = row.previousElementSibling, heading = above?.hasAttribute("data-voice-part-list-heading") ? above : row;
      const hiddenAbove = box.top - heading.getBoundingClientRect().top, hiddenBelow = row.getBoundingClientRect().bottom - box.bottom;
      if (hiddenAbove > 0) list.current!.scrollTop -= hiddenAbove + LIST_EDGE;
      else if (hiddenBelow > 0) list.current!.scrollTop += hiddenBelow + LIST_EDGE;
    };
    const opener = rows.find((row) => idOf(row) === activeId && isOpen(row));
    const itsRows = opener ? rows.filter((row) => row !== opener && isWithin(row, idOf(opener))) : [];
    const lastToShow = itsRows[Math.min(ROWS_IN_VIEW_WHEN_ONE_OPENS, itsRows.length) - 1];
    inView(lastToShow && idOf(lastToShow));
    inView(activeId);
    seeWhetherItGoesOn();
  }, [open, placed, activeId, unfolded, id, rows.length]);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !trigger.current?.contains(target)) close(false);
    };
    const dismiss = () => close(false);
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [open]);

  const moveTo = (index: number) => { const next = ids[(index + ids.length) % ids.length]; if (next !== undefined) setActiveId(next); };
  const onKeyDown = (event: KeyboardEvent) => {
    const row = rows.find((one) => idOf(one) === activeId);
    const handled = () => { event.preventDefault(); event.stopPropagation(); };
    if (event.key === "Escape") { handled(); close(); }
    else if (event.key === "Tab") close();
    else if (event.key === "ArrowDown") { handled(); moveTo(active + 1); }
    else if (event.key === "ArrowUp") { handled(); moveTo(active - 1); }
    else if (event.key === "Home") { handled(); moveTo(0); }
    else if (event.key === "End") { handled(); moveTo(ids.length - 1); }
    else if (event.key === "Enter" || event.key === " ") { handled(); if (activeId === SAME_AS_CALLS) follow(); else if (activeId === THIS_PHONE) hearOnThisPhone(); else choose(row); }
    else if (event.key === "ArrowRight" && row && opensOf(row)) { handled(); if (isOpen(row)) moveTo(active + 1); else if (row.kind === "service") unfoldService(row.offer); else if (row.kind === "add-language") foldOrUnfoldLanguages(row, true); else unfoldModel(row); }
    else if (event.key === "ArrowLeft" && row && unfolded.row && isWithin(row, unfolded.row)) {
      handled();
      const adding = rows.find((one) => one.kind === "add-language" && one.open && isWithin(row, idOf(one)));
      if (adding) foldOrUnfoldLanguages(adding, false); else fold();
    }
  };

  const shown = (row: ListedRow) => {
    const pickedHere = isPickedHere(row);
    return (
      <div key={idOf(row)} id={domId(idOf(row))} role="treeitem" aria-level={row.kind === "service" || row.kind === "on-computer" ? 1 : row.kind === "language" ? 3 : 2} aria-selected={pickedHere}
        aria-expanded={opensOf(row) ? isOpen(row) : undefined} aria-busy={(row.kind === "service" && reading === row.offer.from) || undefined}
        data-voice-part-list-row={idOf(row)} data-highlighted={idOf(row) === activeId ? "" : undefined}
        onPointerMove={() => setActiveId(idOf(row))} onClick={(event) => { if (!isStrayClick(row, event.target)) choose(row); }}
        className={cn(ROW, row.kind === "on-computer" && "min-h-[42px] py-1")}>
        <RowBody row={row} reading={reading === row.offer.from} />
        {pickedHere && <Check size={14} className="relative col-start-5 shrink-0 justify-self-end text-accent" aria-hidden="true" />}
      </div>
    );
  };
  const group = (name: string, heading: string, its: readonly ListedRow[]) => its.length > 0 && (
    <div role="group" aria-labelledby={`${id}-${name}`} className="contents">
      <div id={`${id}-${name}`} data-voice-part-list-heading="" className="col-span-full flex h-7 shrink-0 items-center px-0.5 text-[12px] leading-4 text-ink-tertiary">{heading}</div>
      {its.map(shown)}
    </div>
  );

  return (
    <>
      <button ref={trigger} type="button" aria-label={`${title}: ${value}`} aria-haspopup="tree" aria-expanded={open} aria-controls={open ? `${id}-list` : undefined}
        data-voice-part-list={part}
        onMouseDown={(event) => { if (event.button === 0) event.preventDefault(); }}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); show(); } }}
        className={cn(
          "group inline-flex h-7 min-w-0 max-w-[240px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-ink/[0.06] py-1 pl-2 pr-2 text-[13px] leading-[18px] tracking-[-0.08px] text-ink",
          "[transition:color_100ms_ease,background-color_100ms_ease] hover:bg-ink/[0.09] aria-expanded:bg-ink/[0.09]",
          "outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus",
        )}>
        {mark}
        <span className="min-w-0 flex-1 truncate text-start">{value}</span>
        <Icon name="chevron-down" size={10} className="shrink-0 text-ink/[0.66] transition-[rotate] duration-150 ease-out group-aria-expanded:rotate-180 group-aria-expanded:text-ink motion-reduce:transition-none" />
      </button>
      {motion.shown && place && createPortal(
        <div ref={list} {...motion.exitProps} id={`${id}-list`} role="tree" tabIndex={-1} aria-label={title}
          aria-activedescendant={active >= 0 ? domId(ids[active]!) : undefined} data-voice-part-list-open={part} onKeyDown={onKeyDown} onScroll={seeWhetherItGoesOn}
          style={{ top: place.top, bottom: place.bottom, right: place.right, width: `min(${WIDTH}px, calc(100vw - ${2 * WINDOW_EDGE}px))`, maxHeight: place.maxHeight, transformOrigin: place.up ? "right bottom" : "right top" }}
          className={cn(motion.className, COLUMNS, "fixed z-[2147482000] content-start gap-y-0.5 overflow-y-auto rounded-2xl bg-menu px-3.5 py-1.5 text-[13px] leading-[18px] tracking-[-0.08px] text-ink shadow-(--shadow-popover) outline-none [scrollbar-width:none]")}>
          {followsCalls && besideTheList(SAME_AS_CALLS, followsCallsNow, follow, <Phone size={14} aria-hidden="true" />, t("voice.dictation.sameAsCalls"), followsCalls.hears)}
          {thisPhone && besideTheList(THIS_PHONE, thisPhone.picked, hearOnThisPhone, <Smartphone size={14} aria-hidden="true" />, t("mobile.settings.phone"), t("dictation.thisPhone.hint"))}
          {group("on-computer", t("voice.local.name"), onComputer)}
          {group("services", t("voice.settings.services"), services)}
          {goesOnBelow && <div aria-hidden className={FADE_OVER_ITS_LAST_ROW} />}
        </div>,
        document.body,
      )}
    </>
  );
}

const megabytes = (bytes: number): string => String(Math.round(bytes / 1_000_000));

function DownloadBar({ received, whole, says }: { received: number; whole: number; says: string }) {
  const done = whole > 0 ? Math.min(100, Math.round((received / whole) * 100)) : 0;
  return (
    <span role="progressbar" aria-label={says} aria-valuemin={0} aria-valuemax={100} aria-valuenow={done} data-voice-part-download-bar="" className="h-1 w-24 shrink-0 overflow-hidden rounded-full bg-ink/[0.12] max-sm:ms-[42px] max-sm:flex-1">
      <span className="block h-full rounded-full bg-ink transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${done}%` }} />
    </span>
  );
}

export interface ForDictation { followsCalls?: FollowsCalls; thisPhone?: ThisPhone; hint: string; besideALiveVoice: boolean }

export function DictationRowShell({ besideALiveVoice, hint, warning, children }: { besideALiveVoice: boolean; hint: ReactNode; warning?: string; children: ReactNode }) {
  if (besideALiveVoice) return <PartRow part="hears" joins={false} warning={warning} subtitle={hint}>{children}</PartRow>;
  return <SettingRow title={partTitle("hears")} subtitle={warning ? <Warning>{warning}</Warning> : hint}>{children}</SettingRow>;
}

export function ListedPartRow({ part, preset: asThePageReadIt, offers: asThePageReadThem, onAddKey, onPick, dictation }: { part: ListedPart; preset: MixOnTheWire; offers: readonly Offer[]; onAddKey?: AddKey; onPick?: (pick: PartPick) => void; dictation?: ForDictation }) {
  const hereNow = useModelsOnThisComputer(), offers = offersAsOnThisComputerNow(asThePageReadThem, hereNow);
  const [answered, setAnswered] = useState<{ to: MixOnTheWire; preset: MixOnTheWire } | null>(null);
  const preset = answered?.to === asThePageReadIt ? answered.preset : asThePageReadIt;
  const { state, dispatch } = useStore();
  const { open } = useSubPage();
  const [refusal, setRefusal] = useState<string | null>(null);
  const saved = preset.parts[part], from = saved.from, asSavedNow = JSON.stringify(preset.parts);
  useEffect(() => { setRefusal(null); }, [preset.id, asSavedNow]);
  useEffect(() => () => forgetThinkingThatLeft(preset.id), [preset.id]);
  const notSetUp = from !== "local" && preset.needs.some((need) => need.kind === "key" && need.service === from);
  const keyMissing = notSetUp && from !== OWN_SERVER, addressMissing = notSetUp && from === OWN_SERVER;
  const cannotRunHere = from === "local" && preset.needs.some((need) => need.kind === "cannot-run");
  const onThisComputer = cannotRunHere ? undefined : modelOnThisComputer(offers, saved), here = onThisComputer?.onComputer;
  const phase = here?.state.phase, received = here && "received" in here.state ? here.state.received : 0;
  const itRunsOn = hereNow.find(({ id }) => id === here?.downloadedAs)?.runsOn;
  const waitsOnlyForWhatItRunsOn = Boolean(here && itRunsOn?.some(({ bytesLeft }) => bytesLeft > 0) && phase !== "ready" && phase !== "missing" && received >= here.bytes);
  const arriving = here && !waitsOnlyForWhatItRunsOn ? { received, whole: here.bytes } : undefined;
  const waitsQuietly = useContext(DownloadsWithThePagesOwnButton);
  const downloadsFromHere = !phoneApp();
  const calm = useContext(CalmUntilInUse) && phase === "missing" && here !== undefined && !wasRemovedByThePerson(here.downloadedAs);
  const showAsTheServerHasIt = async () => {
    const asTheServerHasIt = await settingsAsSavedNow().catch(() => state.config && { ...state.config });
    if (asTheServerHasIt) dispatch({ type: "configStatus", config: asTheServerHasIt });
  };
  const arrived = phase === "ready", sawItArrive = useRef(arrived);
  useEffect(() => {
    if (arrived && !sawItArrive.current) void showAsTheServerHasIt();
    sawItArrive.current = arrived;
  });
  const download = (id: string) => { setRefusal(null); forgetItWasRemoved(id); downloadModel(id).catch((cause) => setRefusal(friendlyError(cause))); };
  const cancel = (id: string) => { cancelDownload(id).catch((cause) => setRefusal(friendlyError(cause))); };
  const pick = async (next: PartPick) => {
    setRefusal(null);
    if (onPick) onPick(next);
    else {
      try {
        setAnswered({ to: asThePageReadIt, preset: await savePart(preset.id, part, next) as MixOnTheWire });
      } catch (cause) {
        setRefusal(friendlyError(cause));
        return;
      }
    }
    const missing = waitsQuietly ? undefined : fileToDownloadFor(offers, next);
    if (missing) download(missing);
    if (!onPick) await showAsTheServerHasIt();
  };
  const properName = saved.model === undefined ? undefined : offers.flatMap((offer) => (offer.from === from ? [offer.recommended, ...offer.models] : [])).find(({ id }) => id === saved.model)?.name;
  const soFar = arriving && { done: megabytes(arriving.received), size: downloadSize(arriving.whole) };
  const downloading = phase === "downloading" && soFar && arriving ? (waitsQuietly ? downloadedSoFar(arriving.received, arriving.whole) : t("voice.parts.downloading", soFar)) : undefined;
  const stoppedWithoutAFault = phase === "unfinished" && soFar ? t("voice.parts.downloadStopped", soFar) : undefined;
  const stopped = !soFar || !here ? undefined
    : here.state.phase === "failed" ? t(here.state.offline ? "voice.parts.downloadOffline" : "voice.parts.downloadFailed", soFar)
    : phase !== "missing" || waitsQuietly || calm ? undefined
    : onThisComputer && wasRemovedByThePerson(here.downloadedAs) ? t("voice.parts.removed", { model: onThisComputer.name }) : t("voice.parts.notDownloaded", { size: soFar.size });
  const missing = keyMissing ? t(part === "hears" ? "voice.parts.needsKeyToHear" : "voice.parts.needsKeyToSpeak", { service: serviceName(from) }) : cannotRunHere ? t("voice.presets.notForThisComputer") : stopped;
  const follows = dictation?.followsCalls;
  const subtitle = refusal ? <Warning>{refusal}</Warning> : downloading ? secondLine(downloading) : stoppedWithoutAFault ? secondLine(stoppedWithoutAFault) : dictation ? secondLine(dictation.hint) : undefined;
  const controls = (
    <>
      {downloading && arriving && <DownloadBar {...arriving} says={downloading} />}
      {downloading && here && <button type="button" data-voice-part-cancel="" className={BUTTON_BESIDE_A_PILL} onClick={() => cancel(here.downloadedAs)}>{t("voice.key.cancel")}</button>}
      {downloadsFromHere && here && arriving && ((phase === "missing" && !waitsQuietly && !calm) || phase === "unfinished" || phase === "failed") && (
        <button type="button" data-voice-part-download="" className={BUTTON_BESIDE_A_PILL} onClick={() => download(here.downloadedAs)}>{t(phase === "missing" ? "voice.local.download" : received > 0 ? "voice.parts.resume" : "voice.parts.tryAgain")}</button>
      )}
      {keyMissing && onAddKey && <button type="button" data-voice-part-add-key={from} className={BUTTON_BESIDE_A_PILL} onClick={() => onAddKey(from)}>{t("voice.key.add")}</button>}
      {addressMissing && (!onPick || dictation) && <button type="button" data-voice-part-address="" className={BUTTON_BESIDE_A_PILL} onClick={() => { const page = servicePage(OWN_SERVER); open(page.id, page.title); }}>{t("voice.settings.ownServer.address")}</button>}
      {calm && here && <PartSize>{downloadSize(here.bytes)}</PartSize>}
      <PartList part={part} title={dictation ? t("voice.services.dictation") : partTitle(part)} offers={offers} picked={{ ...saved, nameOnTheServer: preset.models[part], inItsServicesOwnCall: preset.thinksStaysWith?.[part] }} onPick={(next) => void pick(next)}
        languageFiles={downloadsFromHere ? { download, cancel } : undefined}
        followsCalls={follows} thisPhone={dictation?.thisPhone} mark={follows?.picked ? null : <ServiceLogo id={from} size={14} />} value={follows?.picked ? t("voice.dictation.sameAsCalls") : properName ?? preset.models[part] ?? serviceName(from)} />
    </>
  );
  if (dictation) return <DictationRowShell besideALiveVoice={dictation.besideALiveVoice} hint={subtitle} warning={refusal ? undefined : missing}>{controls}</DictationRowShell>;
  return <PartRow part={part} warning={refusal ? undefined : missing} subtitle={subtitle}>{controls}</PartRow>;
}

const BOTH_LISTED_PARTS = ["hears", "speaks"] as const;

export function ProgramTheModelsRunOn({ preset, offers }: { preset: WirePreset; offers: Readonly<Record<ListedPart, readonly Offer[]>> | null | undefined }) {
  const hereNow = useModelsOnThisComputer();
  const [refusal, setRefusal] = useState<string | null>(null);
  const calmUntilInUse = useContext(CalmUntilInUse);
  const missing = programItMisses(preset), shownOnThisVisit = useRef<{ bytes: number } | null>(null), waitedForOnThisVisit = useRef(new Set<string>());
  if (missing) shownOnThisVisit.current = missing;
  const need = missing ?? shownOnThisVisit.current;
  if (!need || "live" in preset.parts) return null;
  const parts = preset.parts;
  const itsModels = BOTH_LISTED_PARTS.flatMap((part) => {
    const picked = modelOnThisComputer(offers?.[part] ?? [], parts[part]);
    return picked ? hereNow.filter(({ id }) => id === picked.onComputer?.downloadedAs) : [];
  });
  const programFiles = [...new Map(itsModels.flatMap(({ runsOn }) => runsOn.map((file) => [file.path, file] as const))).values()];
  for (const { path, bytesLeft } of programFiles) if (bytesLeft > 0) waitedForOnThisVisit.current.add(path);
  const waitedFor = programFiles.filter(({ path }) => waitedForOnThisVisit.current.has(path));
  const whole = waitedFor.reduce((sum, { bytes }) => sum + bytes, 0), received = waitedFor.reduce((sum, { bytes, bytesLeft }) => sum + bytes - bytesLeft, 0);
  const arrivingWith = itsModels.filter(({ state }) => state.phase === "downloading");
  const soFar = { done: megabytes(received), size: downloadSize(whole) };
  const downloading = arrivingWith.length > 0 ? t("voice.parts.downloading", soFar) : undefined;
  const waitOnlyForIt = itsModels.filter(({ state, bytes }) => (state.phase === "failed" || state.phase === "unfinished" || state.phase === "downloading") && state.received >= bytes);
  const failed = waitOnlyForIt.flatMap(({ state }) => (state.phase === "failed" ? [state] : []))[0];
  const stopped = downloading ? undefined
    : failed ? <Warning>{t(failed.offline ? "voice.parts.downloadOffline" : "voice.parts.downloadFailed", soFar)}</Warning>
    : waitOnlyForIt.length > 0 && received > 0 ? secondLine(t("voice.parts.downloadStopped", soFar)) : undefined;
  const onlyTheProgramIsLeft = missesOnlyTheProgram(preset) || waitOnlyForIt.length > 0;
  const calm = calmUntilInUse && !downloading && !stopped;
  const said = (cause: unknown) => setRefusal(friendlyError(cause));
  const offersDownload = onlyTheProgramIsLeft && !downloading && !calm && !phoneApp();
  return (
    <div data-setting-row="" data-voice-program-line="" className={cn(rowCls, "min-h-[52px] gap-x-3 max-sm:flex-wrap")}>
      <span aria-hidden="true" className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink-secondary"><HardDrive size={15} /></span>
      <RowText title={t("voice.files.program")} hint={refusal ? <Warning>{refusal}</Warning> : !missing ? secondLine(t("voice.local.downloaded")) : stopped ?? (calm ? undefined : secondLine(downloading ?? downloadSize(need.bytes)))} />
      {missing && (calm || (onlyTheProgramIsLeft && (downloading || offersDownload))) && (
        <div className={cn(rowEndCls, "max-sm:basis-full")}>
          {calm && <PartSize>{downloadSize(need.bytes)}</PartSize>}
          {onlyTheProgramIsLeft && downloading && <DownloadBar received={received} whole={whole} says={downloading} />}
          {onlyTheProgramIsLeft && downloading && <button type="button" data-voice-program-cancel="" className={BUTTON_BESIDE_A_PILL} onClick={() => { setRefusal(null); Promise.all(arrivingWith.map(({ id }) => cancelDownload(id))).catch(said); }}>{t("voice.key.cancel")}</button>}
          {offersDownload && <button type="button" data-voice-program-download="" className={BUTTON_BESIDE_A_PILL} onClick={() => { setRefusal(null); downloadWhatItMisses(preset).catch(said); }}>{t(!stopped ? "voice.local.download" : received > 0 ? "voice.parts.resume" : "voice.parts.tryAgain")}</button>}
        </div>
      )}
    </div>
  );
}
