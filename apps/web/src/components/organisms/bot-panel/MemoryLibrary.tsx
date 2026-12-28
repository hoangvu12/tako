import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { dayCards, daysAgo, matching, memoriesOf, newestFirst, type LibraryFactView, type MemoryPlace } from "@/lib/memory-library";
import { type Bot } from "@/state/store";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { Icon } from "@/components/atoms/icons/Icon";
import { Card, NoteRow, rowCls } from "@/components/molecules/ListRows";
import { RowIconButton, rowButtonCls, rowPrimaryCls } from "@/components/molecules/GrokDialog";
import { SearchField } from "@/components/molecules/SearchField";
import { DELETE_UNDO_MS } from "@/components/molecules/Toast";
import { UndoToast } from "@/components/molecules/UndoToast";
import { MemoryReadError } from "@/components/molecules/rows";
import { type MemoryLibraryState } from "./use-memory-library";

const LABEL_MAX = 60;
const FACT_MAX_CHARS = 1_000;
const WEEK_DAYS = 7;
const textCls = "text-[13px] leading-[18px] tracking-[0.015em]";
const rowEndCls = "flex h-9 w-14 shrink-0 items-center justify-end";

const clipped = (text: string) => text.length > LABEL_MAX ? `${text.slice(0, LABEL_MAX - 1).trimEnd()}…` : text;

export function memoryCount(count: number): string {
  return count === 1 ? t("botPanel.memories.count.one") : t("botPanel.memories.count.other", { count });
}

function learnedOn(at: number, now: number): string {
  const ago = daysAgo(at, now);
  if (ago <= 0) return t("chat.day.today");
  if (ago === 1) return t("chat.day.yesterday");
  const date = new Date(at);
  if (ago < WEEK_DAYS) return date.toLocaleDateString(activeLocale(), { weekday: "long" });
  const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  if (date.getFullYear() !== new Date(now).getFullYear()) options.year = "numeric";
  return date.toLocaleDateString(activeLocale(), options);
}

const WaitingMemory = () => <div aria-busy="true" className={rowCls}><div className="h-9" /></div>;

function HeadAction({ children, onClick, disabled, ...rest }: { children: ReactNode; onClick: () => void; disabled?: boolean; "data-memory-action": string }) {
  return (
    <button type="button" {...rest} disabled={disabled} onClick={onClick}
      className={cn(textCls, "relative cursor-pointer rounded-md text-ink max-sm:text-[14px] max-sm:leading-5 max-sm:font-medium before:absolute before:-inset-x-2 before:-inset-y-1.5 before:content-[''] enabled:hover:text-ink-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-default disabled:text-ink-tertiary")}>
      {children}
    </button>
  );
}

function SentenceField({ start, label, busy, error, onSave, onCancel }: { start: string; label: string; busy: boolean; error: string | null; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(start);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  }, [text]);
  useLayoutEffect(() => {
    const area = field.current;
    area?.focus();
    area?.setSelectionRange(area.value.length, area.value.length);
  }, []);
  const ready = Boolean(text.trim()) && text.trim() !== start.trim() && !busy;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) onSave(text.trim());
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    } else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      submit(event);
    }
  };
  return (
    <>
      <form data-memory-field="" onSubmit={submit} className={cn(rowCls, "items-start max-sm:flex-wrap")}>
        <div className="flex min-h-9 min-w-0 flex-1 rounded-[10px] bg-app px-3 py-[9px] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-ink)_34%,transparent)] max-sm:basis-full">
          <textarea ref={field} rows={1} value={text} maxLength={FACT_MAX_CHARS} aria-label={label} onChange={(event) => setText(event.target.value)} onKeyDown={keys}
            className={cn(textCls, "block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-ink outline-none")} />
        </div>
        <div className="ms-auto flex h-9 shrink-0 items-center gap-2">
          <button type="button" onClick={onCancel} className={cn(rowButtonCls, "bg-transparent text-ink-secondary enabled:hover:bg-ink/6")}>{t("common.cancel")}</button>
          <button type="submit" disabled={!ready} className={rowPrimaryCls}>{t("common.save")}</button>
        </div>
      </form>
      {error && <NoteRow tone="warn">{error}</NoteRow>}
    </>
  );
}

function Tick({ on, label }: { on: boolean; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label}
      className={cn("flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus")}>
      <span className={cn("flex size-4 items-center justify-center rounded-[5px] max-sm:size-5 max-sm:rounded-[6px]", on ? "bg-ink text-app" : "shadow-[inset_0_0_0_1.25px_color-mix(in_srgb,var(--color-ink)_40%,transparent)]")}>
        {on && <Icon name="check" size={10} />}
      </span>
    </button>
  );
}

function Sentence({ fact, day }: { fact: LibraryFactView; day: string }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const words = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = words.current;
    if (box && !open) setLong(box.scrollHeight > box.clientHeight + 1);
  }, [fact.text, open]);
  const stop = (toggle: () => void) => (event: { stopPropagation(): void }) => { event.stopPropagation(); toggle(); };
  return (
    <div className={cn(textCls, "min-w-0 flex-1")}>
      <div ref={words} data-selectable="" data-row-title="" className={cn("relative text-pretty text-ink [overflow-wrap:anywhere] max-sm:font-normal!", !open && "line-clamp-4")}>
        {fact.text}
        {long && !open && (
          <button type="button" data-memory-more="" onClick={stop(() => setOpen(true))}
            className="absolute end-0 bottom-0 cursor-pointer bg-[linear-gradient(90deg,transparent,var(--color-composer)_24px)] ps-7 text-ink-secondary hover:text-ink rtl:bg-[linear-gradient(270deg,transparent,var(--color-composer)_24px)] max-sm:bg-[linear-gradient(90deg,transparent,var(--color-menu)_24px)] max-sm:rtl:bg-[linear-gradient(270deg,transparent,var(--color-menu)_24px)]">
            {t("botPanel.memories.more")}
          </button>
        )}
      </div>
      {long && open && <button type="button" data-memory-less="" onClick={stop(() => setOpen(false))} className="block cursor-pointer text-ink-secondary hover:text-ink">{t("botPanel.memories.less")}</button>}
      <div data-row-hint="" className="text-ink-secondary">{day}</div>
    </div>
  );
}

function MemoryRow({ fact, day, picked, busy, onPick, onChange, onForget }: {
  fact: LibraryFactView;
  day: string;
  picked: boolean | null;
  busy: boolean;
  onPick: () => void;
  onChange: () => void;
  onForget: () => void;
}) {
  const picking = picked !== null;
  return (
    <div data-memory-fact={fact.id} onClick={picking ? onPick : undefined}
      className={cn(rowCls, "group/row items-start hover:bg-ink/[0.04]", picking && "cursor-pointer")}>
      <Sentence fact={fact} day={day} />
      <div className={rowEndCls}>
        {picking ? <Tick on={picked} label={clipped(fact.text)} /> : (
          <>
            <RowIconButton reveal icon="pencil" data-modal-action="change" label={t("botPanel.memories.changeOne", { memory: clipped(fact.text) })} disabled={busy} onClick={onChange} />
            <RowIconButton reveal icon="trash" data-modal-action="forget" label={t("botPanel.memories.forgetOne", { memory: clipped(fact.text) })} disabled={busy} onClick={onForget} />
          </>
        )}
      </div>
    </div>
  );
}

export function MemoryList({ bot, library, place }: { bot: Bot; library: MemoryLibraryState; place: MemoryPlace }) {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState<LibraryFactView | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const askConfirm = useAskOnBotDevice();
  const { view, readFailed, askAgain, error, dismissError, working, forgotten, settleForgotten } = library;

  const now = Date.now();
  const all = view ? memoriesOf(view, place) : [];
  const searching = Boolean(query.trim());
  const shown = matching(all, query);
  const rows = changing && !shown.some((fact) => fact.id === changing.id) ? newestFirst([...shown, changing]) : shown;
  const chosen = picked ? shown.filter((fact) => picked.has(fact.id)) : [];
  const heading = picked ? t("botPanel.memories.selected", { count: chosen.length })
    : !searching || !view ? all.length ? memoryCount(all.length) : t("botPanel.memories.title")
      : shown.length ? t("botPanel.memories.matching", { shown: shown.length, count: all.length }) : t("botPanel.memories.noMatches");

  const startAdding = () => {
    dismissError();
    setChanging(null);
    setQuery("");
    setAdding(true);
  };
  const startChanging = (fact: LibraryFactView) => {
    dismissError();
    setAdding(false);
    setChanging(fact);
  };
  const startPicking = () => {
    setAdding(false);
    setChanging(null);
    setPicked(new Set());
  };
  const toggle = (id: string) => setPicked((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const forgetChosen = async () => {
    const count = chosen.length;
    const sure = await askConfirm({
      title: count === 1 ? t("botPanel.memories.askForget.one") : t("botPanel.memories.askForget.other", { count }),
      body: place === "shared" ? t("botPanel.memories.askBodyShared") : t("botPanel.memories.askBody", { name: bot.name }),
      confirmLabel: count === 1 ? t("botPanel.memories.confirmForget.one") : t("botPanel.memories.confirmForget.other", { count }),
    });
    if (sure && await library.forgetMany(chosen.map((fact) => fact.id))) setPicked(null);
  };
  const save = async (text: string) => { if (await library.add(place, text)) setAdding(false); };
  const change = async (fact: LibraryFactView, text: string) => {
    const stillThere = all.some((one) => one.id === fact.id);
    if (await (stillThere ? library.change(fact, text) : library.add(place, text))) setChanging(null);
  };

  return (
    <section data-memory-list={place} aria-label={t("botPanel.memories.title")} className="flex flex-col gap-2.5">
      <div className={cn(textCls, "flex min-h-[18px] items-center justify-between gap-4 ps-3.5 pe-0.5 text-ink-secondary max-sm:px-4")}>
        <h3 data-memory-heading="" data-settings-heading="" aria-live="polite" className="m-0 min-w-0 truncate text-[13px] font-normal leading-[18px] tabular-nums">{heading}</h3>
        <div className="flex shrink-0 items-center gap-[18px]">
          {picked ? (
            <>
              <HeadAction data-memory-action="select-all" disabled={!shown.length} onClick={() => setPicked(new Set(shown.map((fact) => fact.id)))}>{t("botPanel.memories.selectAll")}</HeadAction>
              <HeadAction data-memory-action="forget" disabled={!chosen.length || working} onClick={() => void forgetChosen()}>{t("botPanel.memories.forget")}</HeadAction>
              <HeadAction data-memory-action="cancel" onClick={() => setPicked(null)}>{t("common.cancel")}</HeadAction>
            </>
          ) : (
            <>
              {view && readFailed && <HeadAction data-memory-action="ask-again" onClick={() => void askAgain()}>{t("common.notRefreshed")}</HeadAction>}
              {all.length > 0 && <HeadAction data-memory-action="select" disabled={!shown.length} onClick={startPicking}>{t("botPanel.memories.select")}</HeadAction>}
              <HeadAction data-memory-action="add" disabled={!view} onClick={startAdding}>{t("common.add")}</HeadAction>
            </>
          )}
        </div>
      </div>
      <SearchField value={query} onChange={setQuery} label={t("botPanel.memories.search")} className="h-9 bg-composer ps-3 max-sm:h-11 max-sm:bg-menu max-sm:ps-4" />
      <div className="flex flex-col gap-2">
        {adding && (
          <Card data-memory-adding="" className="mt-0">
            <SentenceField start="" label={t("common.add")} busy={working} error={error} onSave={(text) => void save(text)} onCancel={() => setAdding(false)} />
          </Card>
        )}
        {!view ? (
          <Card className="mt-0">{readFailed ? <MemoryReadError readAgain={askAgain} /> : <WaitingMemory />}</Card>
        ) : rows.length === 0 ? (
          <Card data-memory-none="" className="mt-0">
            <div className={cn(rowCls, textCls, "justify-between text-ink-secondary")}>
              <span className="min-w-0 [overflow-wrap:anywhere] max-sm:text-[16px] max-sm:leading-[22px]">
                {searching ? t("botPanel.memories.noMatch", { query: query.trim() }) : place === "shared" ? t("botPanel.memories.sharedEmpty") : t("botPanel.memories.empty", { name: bot.name })}
              </span>
              {searching && <button type="button" className={rowButtonCls} onClick={() => setQuery("")}>{t("botPanel.memory.clearSearch")}</button>}
            </div>
          </Card>
        ) : dayCards(rows, now).map((card) => (
          <Card key={Math.min(daysAgo(card[0]!.learnedAt, now), 2)} data-memory-day="" className="mt-0">
            {card.map((fact) => changing?.id === fact.id ? (
              <SentenceField key={fact.id} start={fact.text} label={t("botPanel.memories.changeOne", { memory: clipped(fact.text) })} busy={working} error={error}
                onSave={(text) => void change(fact, text)} onCancel={() => setChanging(null)} />
            ) : (
              <MemoryRow key={fact.id} fact={fact} day={learnedOn(fact.learnedAt, now)} picked={picked ? picked.has(fact.id) : null} busy={working}
                onPick={() => toggle(fact.id)} onChange={() => startChanging(fact)} onForget={() => void library.forget(fact)} />
            ))}
          </Card>
        ))}
      </div>
      {error && !adding && changing === null && <Card className="mt-0"><NoteRow tone="warn">{error}</NoteRow></Card>}
      {forgotten && <UndoToast key={forgotten.id} text={t("botPanel.memories.forgotten")} failedText={t("botPanel.memories.undoFailed")}
        timeoutMs={DELETE_UNDO_MS} onUndo={forgotten.restore} onDone={settleForgotten} />}
    </section>
  );
}
