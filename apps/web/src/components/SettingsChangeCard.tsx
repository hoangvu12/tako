import { useContext, useId, useState } from "react";
import { ArrowRight, ChevronRight, SlidersHorizontal } from "../icons";
import { lastWhen } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { friendlyError } from "@/lib/plain-error";
import { settingsTitle, settingWords } from "@/lib/settings-change";
import { api, ApiError, StoreContext } from "@/state/store";
import {
  canUndoSettings, changedLines, isLongSetting, settingGroup, settingLabel, settingValue, type ChangedLine, type SettingChange, type SettingsChange, type SettingWords,
} from "../../../../packages/shared/settings-change";

const useSettingWords = (): SettingWords => settingWords(useContext(StoreContext)?.state.instances ?? []);

const counted = (count: number, one: "settingsCard.lines.added.one" | "settingsCard.lines.removed.one", many: "settingsCard.lines.added" | "settingsCard.lines.removed") => t(count === 1 ? one : many, { count });

function linesSummary(lines: readonly ChangedLine[]): string {
  const added = lines.filter(({ is }) => is === "added").length, removed = lines.filter(({ is }) => is === "removed").length;
  return [
    added > 0 && counted(added, "settingsCard.lines.added.one", "settingsCard.lines.added"),
    removed > 0 && counted(removed, "settingsCard.lines.removed.one", "settingsCard.lines.removed"),
  ].filter(Boolean).join(", ");
}

function ChangedText({ lines }: { lines: readonly ChangedLine[] }) {
  const near = (index: number) => lines.slice(Math.max(0, index - 1), index + 2).some(({ is }) => is !== "same");
  return (
    <div dir="auto" className="mb-2 max-h-60 overflow-y-auto rounded-[8px] bg-(--card-code-fill) py-2 text-[13px] leading-5">
      {lines.map(({ line, is }, index) => near(index) ? (
        <div key={index} className={cn("grid grid-cols-[12px_minmax(0,1fr)] gap-2 px-3", is === "added" ? "bg-success/10 text-ink" : is === "removed" ? "bg-danger/10 text-ink-secondary" : "text-ink-tertiary")}>
          <span className="select-none text-ink-tertiary">{is === "added" ? "+" : is === "removed" ? "−" : ""}</span>
          <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{line || " "}</span>
        </div>
      ) : near(index - 1) || index === 0 ? <div key={index} className="px-3 text-ink-tertiary">…</div> : null)}
    </div>
  );
}

function SettingRow({ row, words }: { row: SettingChange; words: SettingWords }) {
  const [open, setOpen] = useState(false);
  const textId = useId();
  const long = isLongSetting(row) && !row.failure, lines = long ? changedLines(row) : [];
  const from = row.from === undefined || long ? "" : settingValue(row, "from", words);
  return (
    <>
      <div data-setting-row={row.setting} className="grid min-h-[34px] grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3 py-1.5 text-[14px] leading-5 sm:grid-cols-[176px_minmax(0,1fr)]">
        <span className="break-words text-ink">{settingLabel(row, words)}</span>
        {long ? (
          <button type="button" aria-expanded={open} aria-controls={textId} onClick={() => setOpen(!open)}
            className="-mx-1.5 flex min-w-0 items-center gap-1.5 justify-self-start rounded-md px-1.5 text-start font-medium text-ink hover:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
            <span className="min-w-0">{linesSummary(lines)}</span>
            <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 text-ink-tertiary", open ? "rotate-90" : "rtl:-scale-x-100")} />
          </button>
        ) : (
          <span dir="auto" className="flex min-w-0 flex-wrap items-center gap-x-2">
            {from && <span className="min-w-0 max-w-full text-ink-tertiary [overflow-wrap:anywhere]">{from}</span>}
            {row.failure
              ? <span className="text-danger" title={row.failure}>{t("settingsCard.failed")}</span>
              : <span className="flex min-w-0 items-center gap-2">
                  {from && <ArrowRight size={12} role="img" aria-label={t("settingsCard.becomes")} className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />}
                  <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{settingValue(row, "to", words)}</span>
                </span>}
          </span>
        )}
      </div>
      {long && <div id={textId} hidden={!open}><ChangedText lines={lines} /></div>}
    </>
  );
}

export function SettingRows({ change }: { change: SettingsChange }) {
  const words = useSettingWords();
  const { rows, byBotId, leavesBehind } = change;
  const groups = rows.map((row) => settingGroup(row, words));
  const headed = rows.length > 1 || Boolean(rows[0]?.otherDevice ?? (rows[0]?.owner && rows[0].owner.id !== byBotId));
  return (
    <div className="rounded-[12px] bg-(--card-code-fill) px-3.5 py-1.5">
      {rows.map((row, index) => (
        <div key={`${row.setting} ${row.owner?.id ?? ""} ${row.otherDevice?.id ?? ""}`}>
          {headed && groups[index] !== groups[index - 1] && <p className="pb-0.5 pt-1.5 text-[13px] leading-[18px] text-ink-tertiary">{groups[index]}</p>}
          <SettingRow row={row} words={words} />
        </div>
      ))}
      {leavesBehind && <p className="whitespace-pre-line break-words py-1.5 text-[13px] leading-[18px] text-warning">{leavesBehind}</p>}
    </div>
  );
}

export function SettingsTitle({ change }: { change: SettingsChange }) {
  const words = useSettingWords();
  return (
    <p dir="auto" className="flex items-start gap-2 break-words text-[15px] font-semibold leading-[22px] text-ink">
      <SlidersHorizontal size={16} aria-hidden="true" className="mt-[3px] shrink-0 text-ink-secondary" />
      <span className="min-w-0">{settingsTitle(change, words)}</span>
    </p>
  );
}

const FOOT = "flex min-h-6 items-center";

export function SettingsChangedCard({ change, at, threadId, requestId, undone }: { change: SettingsChange; at: number; threadId?: string; requestId: string; undone: boolean }) {
  const words = useSettingWords();
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string>();
  const undo = () => {
    if (!threadId || undoing) return;
    setUndoing(true);
    setError(undefined);
    api(`/api/threads/${threadId}/undo`, { method: "POST", body: JSON.stringify({ requestId }) })
      .catch((failure: unknown) => setError(failure instanceof ApiError && failure.body?.code === "changed-since" ? t("automations.card.changedSince") : friendlyError(failure)))
      .finally(() => setUndoing(false));
  };
  const title = settingsTitle(change, words);
  return (
    <section data-settings-change="" aria-label={title} className="w-full max-w-[560px] rounded-xl bg-card px-3.5 py-2.5 text-[13px]">
      <p dir="auto" className="mb-2 flex items-start gap-2 font-medium leading-5 text-ink">
        <SlidersHorizontal size={14} aria-hidden="true" className="mt-[3px] shrink-0 text-accent" />
        <span className="min-w-0 break-words">{title}</span>
      </p>
      <SettingRows change={change} />
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[12px] text-ink-secondary">
        <span className={FOOT}>{upperFirst(lastWhen(at))}</span>
        {undone ? <span className={cn(FOOT, "px-1.5 text-ink-tertiary")}>{t("approval.applied.undone")}</span>
          : threadId && canUndoSettings(change) && (
            <button type="button" onClick={undo} disabled={undoing} className={cn(FOOT, "rounded-md px-1.5 font-medium text-accent hover:bg-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50")}>
              {t(undoing ? "automations.card.undoing" : "automations.card.undo")}
            </button>
          )}
      </div>
      {error && <div role="alert" className="mt-1 text-[12px] text-warning">{error}</div>}
    </section>
  );
}
