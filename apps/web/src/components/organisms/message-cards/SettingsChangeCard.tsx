import { useContext, useId, useState, type ReactNode } from "react";
import { ArrowRight, ChevronRight, SlidersHorizontal } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { changedOnManyBots, changedSettingsLine, movedRows, settingsTitle, settingWords } from "@/lib/settings-change";
import { StoreContext } from "@/state/store";
import {
  canUndoSettings, changedLines, isLongSetting, settingGroup, settingLabel, settingValue, type ChangedLine, type SettingChange, type SettingsChange, type SettingWords,
} from "../../../../../../packages/shared/settings-change";
import { CardSettledRow } from "./AskCard";
import { Pressable } from "@/components/atoms/Pressable";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Problem } from "@/components/molecules/Problem";
import { EventRow, WordsWithFaces } from "@/components/organisms/chat/EventRow";
import { UndoSlot, useUndo } from "./UndoSlot";

const useSettingWords = (): SettingWords => settingWords(useContext(StoreContext)?.state.instances ?? []);

const counted = (count: number, one: "settingsCard.lines.added.one" | "settingsCard.lines.removed.one", many: "settingsCard.lines.added" | "settingsCard.lines.removed") => t(count === 1 ? one : many, { count });

function linesSummary(lines: readonly ChangedLine[]): string {
  const added = lines.filter(({ is }) => is === "added").length, removed = lines.filter(({ is }) => is === "removed").length;
  return [
    added > 0 && counted(added, "settingsCard.lines.added.one", "settingsCard.lines.added"),
    removed > 0 && counted(removed, "settingsCard.lines.removed.one", "settingsCard.lines.removed"),
  ].filter(Boolean).join(", ");
}

export function ChangedText({ lines }: { lines: readonly ChangedLine[] }) {
  const near = (index: number) => lines.slice(Math.max(0, index - 1), index + 2).some(({ is }) => is !== "same");
  return (
    <div dir="auto" className="mb-2 max-h-60 overflow-y-auto rounded-[8px] bg-(--card-code-fill) py-2 text-label leading-5">
      {lines.map(({ line, is }, index) => near(index) ? (
        <div key={index} className={cn("grid grid-cols-[12px_minmax(0,1fr)] gap-2 px-3", is === "added" ? "bg-success/10 text-ink" : is === "removed" ? "bg-danger/10 text-ink-secondary" : "text-ink-tertiary")}>
          <span className={cn("select-none", is === "added" ? "text-ink" : "text-ink-tertiary")}>{is === "added" ? "+" : is === "removed" ? "−" : ""}</span>
          <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{line || " "}</span>
        </div>
      ) : near(index - 1) || index === 0 ? <div key={index} className="px-3 text-ink-tertiary">…</div> : null)}
    </div>
  );
}

function FromTo({ row, words }: { row: SettingChange; words: SettingWords }) {
  const from = row.from === undefined ? "" : settingValue(row, "from", words);
  return (
    <span dir="auto" className="flex min-w-0 flex-wrap items-center gap-x-2">
      {from && <span className="min-w-0 max-w-full text-ink-tertiary [overflow-wrap:anywhere]">{from}</span>}
      {row.failure
        ? <span className="text-danger" title={row.failure}>{t("settingsCard.failed")}</span>
        : <span className="flex min-w-0 items-center gap-2">
            {from && <ArrowRight size={12} role="img" aria-label={t("settingsCard.becomes")} className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />}
            <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{settingValue(row, "to", words)}</span>
          </span>}
    </span>
  );
}

const ROW_GRID = "grid min-h-[34px] grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3 py-1.5 text-body sm:grid-cols-[176px_minmax(0,1fr)]";

function SettingRow({ row, words }: { row: SettingChange; words: SettingWords }) {
  const [open, setOpen] = useState(false);
  const textId = useId();
  const long = isLongSetting(row) && !row.failure, lines = long ? changedLines(row) : [];
  return (
    <>
      <div data-setting-row={row.setting} className={ROW_GRID}>
        <span className="break-words text-ink">{settingLabel(row, words)}</span>
        {long ? (
          <Pressable aria-expanded={open} aria-controls={textId} onClick={() => setOpen(!open)} className="-mx-1.5 flex min-w-0 items-center gap-1.5 justify-self-start rounded-square px-1.5 text-start font-medium text-ink ready:hover:bg-fill">
            <span className="min-w-0">{linesSummary(lines)}</span>
            <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 text-ink-tertiary", open ? "rotate-90" : "rtl:-scale-x-100")} />
          </Pressable>
        ) : <FromTo row={row} words={words} />}
      </div>
      {long && <div id={textId} hidden={!open}><ChangedText lines={lines} /></div>}
    </>
  );
}

export function SettingRows({ change, named = false }: { change: SettingsChange; named?: boolean }) {
  const words = useSettingWords();
  const { rows, byBotId, leavesBehind } = change;
  const groups = rows.map((row) => settingGroup(row, words));
  const headed = named || rows.length > 1 || Boolean(rows[0]?.otherDevice ?? (rows[0]?.owner && rows[0].owner.id !== byBotId));
  return (
    <div className="rounded-[12px] bg-(--card-code-fill) px-3.5 py-1.5">
      {rows.map((row, index) => (
        <div key={`${row.setting} ${row.owner?.id ?? ""} ${row.otherDevice?.id ?? ""}`}>
          {headed && groups[index] !== groups[index - 1] && <p className="pb-0.5 pt-1.5 text-label text-ink-tertiary">{groups[index]}</p>}
          <SettingRow row={row} words={words} />
        </div>
      ))}
      {leavesBehind && <p className="whitespace-pre-line break-words py-1.5 text-label text-warning">{leavesBehind}</p>}
    </div>
  );
}

export function SettingsTitle({ change }: { change: SettingsChange }) {
  const words = useSettingWords();
  return (
    <p dir="auto" className="flex items-start gap-2 break-words text-lead font-semibold text-ink">
      <SlidersHorizontal size={16} aria-hidden="true" className="mt-[3px] shrink-0 text-ink-secondary" />
      <span className="min-w-0">{settingsTitle(change, words)}</span>
    </p>
  );
}

const SHOWN_BOTS = 6.5;

function BotRows({ rows, words, label }: { rows: readonly SettingChange[]; words: SettingWords; label: string }) {
  const bots = useContext(StoreContext)?.state.bots ?? [];
  return (
    <ul tabIndex={0} aria-label={label} style={{ maxHeight: 6 + 34 * SHOWN_BOTS }}
      className={cn("overflow-y-auto overscroll-contain rounded-[12px] bg-(--card-code-fill) px-3.5 pt-1.5", rows.length > SHOWN_BOTS ? "pb-7 [mask-image:linear-gradient(to_bottom,#000_calc(100%-28px),transparent)]" : "pb-1.5")}>
      {rows.map((row) => (
        <li key={row.owner!.id} data-setting-row={row.setting} className={ROW_GRID}>
          <span className="flex min-w-0 items-center gap-2 text-ink">
            <BotAvatar bot={bots.find((bot) => bot.id === row.owner!.id) ?? { name: row.owner!.name, color: "blue" }} state="happy" size={18} motion="none" motionKey={0} animated={false} />
            <bdi dir="auto" className="min-w-0 truncate">{row.owner!.name}</bdi>
          </span>
          <FromTo row={row} words={words} />
        </li>
      ))}
    </ul>
  );
}

function ChangedSettings({ change, label }: { change: SettingsChange; label: string }) {
  const words = useSettingWords();
  const rows = movedRows(change, words), one = rows.length === 1 ? rows[0]! : undefined;
  if (one && isLongSetting(one) && !one.failure) return <ChangedText lines={changedLines(one)} />;
  if (changedOnManyBots(rows) && !rows.some(isLongSetting) && !change.leavesBehind) return <BotRows rows={rows} words={words} label={label} />;
  return <SettingRows change={{ ...change, rows }} named />;
}

interface Settled { change: SettingsChange; threadId?: string; requestId: string; undone: boolean }

export function SettingsChangedLine({ change, threadId, requestId, undone }: Settled) {
  const words = useSettingWords();
  const { undo, undoing, error } = useUndo(threadId, requestId);
  const line = changedSettingsLine(change, words);
  return (
    <div data-settings-change="" className="flex w-full flex-col items-center gap-1">
      <EventRow line={line} botId="" behind={<div className="w-full max-w-[560px] text-start"><ChangedSettings change={change} label={line.words} /></div>}
        beside={<UndoSlot undone={undone} undoing={undoing} onUndo={threadId && canUndoSettings(change) ? undo : undefined} />} />
      <Problem at="inline" className="text-center">{error}</Problem>
    </div>
  );
}

function SameRoomAs({ later, children }: { later: ReactNode; children: ReactNode }) {
  return (
    <span className="grid grid-cols-[minmax(0,1fr)] *:col-start-1 *:row-start-1">
      <span aria-hidden="true" className="invisible">{later}</span>
      <span>{children}</span>
    </span>
  );
}

export function SettingsAnsweredBar({ change, threadId, requestId, undone, answer, below }: Settled & { answer: "allowed" | "denied" | "expired"; below?: ReactNode }) {
  const words = useSettingWords();
  const { undo, undoing, error } = useUndo(threadId, requestId);
  const said = changedSettingsLine(change, words).words;
  const allowed = answer === "allowed";
  const status = t(allowed ? "approval.status.allowed" : answer === "expired" ? "chat.bar.expired" : "approval.status.denied");
  const summaryOf = (shown: SettingsChange) => {
    const { words: line, parts = [line] } = changedSettingsLine(shown, words);
    return <>{status} · <WordsWithFaces parts={parts} /></>;
  };
  const onceApplied = allowed && !change.applied ? { ...change, applied: true as const } : undefined;
  return (
    <div data-settings-change="" className="flex w-full max-w-[560px] flex-col gap-1">
      <CardSettledRow icon={<SlidersHorizontal size={13} />} label={t("settings.title")} tone={allowed ? "done" : answer === "expired" ? "expired" : "closed"}
        summary={onceApplied ? <SameRoomAs later={summaryOf(onceApplied)}>{summaryOf(change)}</SameRoomAs> : summaryOf(change)} summaryWraps ariaLabel={said}
        title={said} detail={<div className="pt-2"><ChangedSettings change={change} label={said} /></div>}
        action={allowed ? <UndoSlot undone={undone} undoing={undoing} onUndo={threadId && canUndoSettings(change) ? undo : undefined} roomKept={Boolean(onceApplied && canUndoSettings(onceApplied))} at="end" className="text-label" /> : undefined} below={below} />
      <Problem at="inline" className="px-4">{error}</Problem>
    </div>
  );
}
