import { useEffect, useRef, useState, type ReactNode } from "react";

import { PickerPill } from "@/components/atoms/PickerPill";
import { FoldingList, FoldingRow } from "@/components/molecules/FoldingList";
import { PickerFrame, usePicker } from "@/components/molecules/PickerFrame";
import { POPUP_EDGE, POPUP_GAP } from "@/components/molecules/popup";
import { Phone, Smartphone } from "@/icons/index";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { useModelsOnThisComputer, type ModelOnThisComputer, type ServiceId } from "../choose/services";
import {
  ALL_FOLDED, idOf, isPicked, isSamePick, openerOf, pickOf, readEveryModel, readsItsModelsWhenOpened, rowsOf,
  type ListedPart, type ListedRow, type Offer, type PartPick, type Picked, type ReadFromServices, type Unfolded,
} from "./part-list";
import { BEFORE_THE_NAME, isOpen, isStrayClick, opensOf, RowBody, Tick } from "./PartListRow";

const TALLEST = 460;
const ROOM_FOR_A_FEW_ROWS = 220;
const ROWS_IN_VIEW_WHEN_ONE_OPENS = 3;
const SAME_AS_CALLS = "same-as-calls";
const THIS_PHONE = "this-phone";

const COLUMNS = "grid auto-rows-max grid-cols-[24px_minmax(0,1fr)_auto_auto_12px] gap-x-2.5 drawer:grid-cols-1";
const LIT_IN_A_CARD = "drawer:focus:before:bg-transparent drawer:keyboard:before:bg-fill-hover drawer:active:before:bg-fill-hover";
const IN_THE_CARD = "drawer:bg-menu drawer:px-4 drawer:before:inset-x-0 drawer:before:rounded-none drawer:nth-2:rounded-t-[16px] drawer:nth-2:before:rounded-t-[16px] drawer:last:rounded-b-[16px] drawer:last:before:rounded-b-[16px]";
const A_CARD_OF_ITS_OWN = "drawer:mb-3 drawer:rounded-[16px] drawer:bg-menu drawer:px-4 drawer:before:inset-x-0 drawer:before:rounded-[16px]";
const ROW = "col-span-full grid min-h-9 shrink-0 grid-cols-subgrid items-center py-1.5 touch:min-h-11 drawer:flex drawer:min-h-13 drawer:gap-x-3";
const HOLDS_A_BUTTON: readonly ListedRow["kind"][] = ["on-computer", "language-file", "language"];
const FADE_OVER_ITS_LAST_ROW = "pointer-events-none sticky -bottom-1.5 z-10 col-span-full -mx-3.5 -mt-9 h-9 rounded-b-2xl bg-linear-to-t from-menu to-transparent drawer:hidden";

const LIST_EDGE = 6;
const GOES_ON_BELOW_PX = 4;

function placeInsideItsWindow(anchor: Element, reachesOverItsWindow: boolean): { side: "top" | "bottom"; maxHeight: number } {
  const box = anchor.getBoundingClientRect();
  const settings = reachesOverItsWindow ? undefined : anchor.closest("[aria-modal=true]")?.getBoundingClientRect();
  const below = Math.min(window.innerHeight, settings?.bottom ?? Infinity) - box.bottom - POPUP_GAP - POPUP_EDGE;
  const above = box.top - Math.max(0, settings?.top ?? 0) - POPUP_GAP - POPUP_EDGE;
  const side = below < ROOM_FOR_A_FEW_ROWS && above > below ? "top" : "bottom";
  return { side, maxHeight: Math.min(TALLEST, side === "top" ? above : below) };
}

function RowsInView({ rows, landsOn, children }: { rows: readonly ListedRow[]; landsOn: string | null; children: ReactNode }) {
  const end = useRef<HTMLDivElement>(null);
  const [goesOnBelow, setGoesOnBelow] = useState(false);
  const opener = rows.find((row) => idOf(row) === landsOn && isOpen(row));
  const itsRows = opener ? rows.filter((row) => idOf(row).startsWith(`${idOf(opener)}/`)) : [];
  const lastToShow = itsRows[Math.min(ROWS_IN_VIEW_WHEN_ONE_OPENS, itsRows.length) - 1];
  const toShow = [...(lastToShow ? [idOf(lastToShow)] : []), ...(landsOn === null ? [] : [landsOn])].join(" ");
  useEffect(() => {
    const list = end.current!.parentElement!;
    for (const id of toShow.split(" ")) {
      const row = [...list.querySelectorAll<HTMLElement>("[data-voice-part-list-row]")].find((one) => one.dataset.voicePartListRow === id);
      if (!row) continue;
      const box = list.getBoundingClientRect();
      const above = row.previousElementSibling, heading = above?.hasAttribute("data-voice-part-list-heading") ? above : row;
      const hiddenAbove = box.top - heading.getBoundingClientRect().top, hiddenBelow = row.getBoundingClientRect().bottom - box.bottom;
      if (hiddenAbove > 0) list.scrollTop -= hiddenAbove + LIST_EDGE;
      else if (hiddenBelow > 0) list.scrollTop += hiddenBelow + LIST_EDGE;
    }
    const seeWhetherItGoesOn = () => setGoesOnBelow(list.scrollHeight - list.scrollTop - list.clientHeight > GOES_ON_BELOW_PX);
    seeWhetherItGoesOn();
    list.addEventListener("scroll", seeWhetherItGoesOn, { passive: true });
    return () => list.removeEventListener("scroll", seeWhetherItGoesOn);
  }, [toShow, rows.length]);
  return (
    <>
      {children}
      <div ref={end} aria-hidden="true" className={cn(FADE_OVER_ITS_LAST_ROW, !goesOnBelow && "hidden")} />
    </>
  );
}

const NOTHING_READ: ReadFromServices = { models: {}, unread: [] };

export interface FollowsCalls { picked: boolean; hears: string | undefined; onPick(): void }
export interface ThisPhone { picked: boolean; onPick(): void }
interface LanguageFiles { download(file: string): void; cancel(file: string): void }

export function PartList({ part, title, offers, picked, mark, value, followsCalls, thisPhone, languageFiles, reachesOverItsWindow = false, onPick }: {
  part: ListedPart;
  title: string;
  offers: readonly Offer[];
  picked: Picked;
  mark: ReactNode;
  value: string;
  followsCalls?: FollowsCalls;
  thisPhone?: ThisPhone;
  languageFiles?: LanguageFiles;
  reachesOverItsWindow?: boolean;
  onPick(pick: PartPick): void;
}) {
  const [unfolded, setUnfolded] = useState<Unfolded>(ALL_FOLDED);
  const [read, setRead] = useState(NOTHING_READ);
  const [reading, setReading] = useState<ServiceId | null>(null);
  const [landsOn, setLandsOn] = useState<string | null>(null);
  const [place, setPlace] = useState<ReturnType<typeof placeInsideItsWindow>>({ side: "bottom", maxHeight: TALLEST });

  const files = useModelsOnThisComputer(), here = { files, locale: activeLocale(), canDownload: languageFiles !== undefined };
  const { onComputer, services } = rowsOf(offers, picked, unfolded, read, here);
  const rows = [...onComputer, ...services];
  const followsCallsNow = Boolean(followsCalls?.picked) && !thisPhone?.picked;
  const isPickedHere = (row: ListedRow) => !followsCalls?.picked && !thisPhone?.picked && isPicked(row, picked);
  const pickedRow = rows.find(isPickedHere);
  const chosen = thisPhone?.picked ? THIS_PHONE : followsCallsNow ? SAME_AS_CALLS : pickedRow ? idOf(pickedRow) : null;

  const { button, frame, id, close } = usePicker({
    onOpen: () => {
      setUnfolded(ALL_FOLDED);
      const closed = rowsOf(offers, picked, ALL_FOLDED, read, here);
      const first = [...closed.onComputer, ...closed.services].find(isPickedHere) ?? (followsCalls ? undefined : closed.onComputer[0] ?? closed.services[0]);
      setLandsOn(thisPhone?.picked ? THIS_PHONE : first ? idOf(first) : followsCalls ? SAME_AS_CALLS : null);
      setPlace(placeInsideItsWindow(button.ref.current!, reachesOverItsWindow));
    },
  });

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
    setLandsOn(idOf(row));
  };
  const unfoldService = (offer: Offer) => {
    const toOpen = { row: offer.from, addsLanguage: false };
    setUnfolded(toOpen);
    const pickedHere = rowsOf(offers, picked, toOpen, read, here).services.find((row) => row.kind === "service-model" && isPicked(row, picked));
    setLandsOn(pickedHere ? idOf(pickedHere) : offer.from);
    if (readsItsModelsWhenOpened(offer) && !read.models[offer.from]) void readModelsOf(offer);
  };
  const fold = () => {
    setLandsOn(unfolded.row);
    setUnfolded(ALL_FOLDED);
  };
  const foldOrUnfoldLanguages = (row: ListedRow, addsLanguage: boolean) => {
    setUnfolded({ ...unfolded, addsLanguage });
    setLandsOn(idOf(row));
  };
  const useFile = ({ id: file, state }: ModelOnThisComputer) => {
    if (state.phase === "downloading") languageFiles?.cancel(file);
    else if (state.phase !== "ready") languageFiles?.download(file);
  };
  const addLanguage = ({ offer, model, language: { file } }: Extract<ListedRow, { kind: "language" }>) => {
    languageFiles?.download(file.id);
    setUnfolded({ ...unfolded, addsLanguage: false });
    setLandsOn(idOf({ kind: "language-file", offer, model, file }));
  };
  const choose = (row: ListedRow) => {
    if (row.kind === "unread") return void readModelsOf(row.offer);
    if (row.kind === "service" && (row.opens || row.open)) return row.open ? fold() : unfoldService(row.offer);
    if (row.kind === "language-file") return useFile(row.file);
    if (row.kind === "add-language") return foldOrUnfoldLanguages(row, !row.open);
    if (row.kind === "language") return addLanguage(row);
    const isAlready = isPickedHere(row) && (!picked.model || isSamePick(pickOf(row), picked));
    if (row.kind === "on-computer" && row.opens) {
      if (row.open && isAlready) return fold();
      unfoldModel(row);
    } else close(true);
    if (!isAlready) onPick(pickOf(row));
  };
  const follow = () => {
    close(true);
    if (followsCalls && !followsCallsNow) followsCalls.onPick();
  };
  const hearOnThisPhone = () => {
    close(true);
    if (thisPhone && !thisPhone.picked) thisPhone.onPick();
  };
  const press = (rowId: string, pointedAt: EventTarget | null) => {
    if (rowId === SAME_AS_CALLS) return follow();
    if (rowId === THIS_PHONE) return hearOnThisPhone();
    const row = rows.find((one) => idOf(one) === rowId);
    if (row && !isStrayClick(row, pointedAt)) choose(row);
  };
  const foldOrUnfold = (rowId: string, opens: boolean) => {
    const row = rows.find((one) => idOf(one) === rowId);
    if (row?.kind === "add-language") foldOrUnfoldLanguages(row, opens);
    else if (!opens) fold();
    else if (row?.kind === "service") unfoldService(row.offer);
    else if (row) unfoldModel(row);
  };
  const besideTheList = (rowId: string, icon: ReactNode, name: string, says: string | undefined) => (
    <FoldingRow id={rowId} data-voice-part-list-row={rowId} className={cn(ROW, A_CARD_OF_ITS_OWN, LIT_IN_A_CARD)} end={chosen === rowId && <Tick />}>
      <span className={cn("relative flex size-6 items-center justify-center text-ink-secondary", BEFORE_THE_NAME)}>{icon}</span>
      <span className="relative col-span-3 flex min-w-0 flex-1 items-center gap-x-2 max-sm:flex-wrap">
        <span className="shrink-0">{name}</span>
        <span data-voice-part-list-model="" className="min-w-0 truncate text-ink-secondary drawer:text-body">{says}</span>
      </span>
    </FoldingRow>
  );
  const shown = (row: ListedRow) => (
    <FoldingRow key={idOf(row)} id={idOf(row)} data-voice-part-list-row={idOf(row)} busy={row.kind === "service" && reading === row.offer.from}
      className={cn(ROW, IN_THE_CARD, LIT_IN_A_CARD, HOLDS_A_BUTTON.includes(row.kind) && "py-1", row.kind === "on-computer" && "min-h-[42px]")} end={chosen === idOf(row) && <Tick />}>
      <RowBody row={row} reading={reading === row.offer.from} />
    </FoldingRow>
  );
  const group = (name: string, heading: string, its: readonly ListedRow[]) => its.length > 0 && (
    <div role="group" aria-labelledby={`${id}-${name}`} className="contents">
      <div id={`${id}-${name}`} data-voice-part-list-heading="" className="col-span-full flex h-7 shrink-0 items-center px-0.5 text-[12px] leading-4 text-ink-tertiary drawer:h-9 drawer:px-4 drawer:text-body">{heading}</div>
      {its.map(shown)}
    </div>
  );

  return (
    <>
      <PickerPill {...button} mark={mark} value={value} aria-label={`${title}: ${value}`} data-voice-part-list={part} />
      <PickerFrame {...frame} label={title} side={place.side} style={{ maxHeight: place.maxHeight }}
        data-voice-part-list-open={part} initialFocus="[tabindex='0']" className="w-[440px] max-w-[calc(100vw-16px)] rounded-2xl">
        <FoldingList label={title} rows={[...(followsCalls ? [SAME_AS_CALLS] : []), ...(thisPhone ? [THIS_PHONE] : [])].map((rowId) => ({ id: rowId, opens: false })).concat(rows.map((row) => ({ id: idOf(row), opens: opensOf(row), within: openerOf(row) })))}
          chosen={chosen} open={rows.filter(isOpen).map(idOf)} landsOn={landsOn} onPress={press} onFold={foldOrUnfold}
          className={cn(COLUMNS, "min-h-0 content-start gap-y-0.5 overflow-y-auto px-3.5 py-1.5 text-[13px] leading-[18px] tracking-[-0.08px] text-ink [scrollbar-width:none] drawer:flex-1 drawer:px-4 drawer:pb-(--window-end) drawer:pt-0 drawer:text-[16px] drawer:leading-[22px] drawer:tracking-normal")}>
          <RowsInView rows={rows} landsOn={landsOn}>
            {followsCalls && besideTheList(SAME_AS_CALLS, <Phone size={14} aria-hidden="true" />, t("voice.dictation.sameAsCalls"), followsCalls.hears)}
            {thisPhone && besideTheList(THIS_PHONE, <Smartphone size={14} aria-hidden="true" />, t("mobile.settings.phone"), t("dictation.thisPhone.hint"))}
            {group("on-computer", t("voice.local.name"), onComputer)}
            {group("services", t("voice.settings.services"), services)}
          </RowsInView>
        </FoldingList>
      </PickerFrame>
    </>
  );
}
