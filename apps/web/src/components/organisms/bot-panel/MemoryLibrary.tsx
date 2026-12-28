import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { dayCards, daysAgo, matching, memoriesOf, newestFirst, type LibraryFactView, type MemoryPlace } from "@/lib/memory-library";
import { type Bot } from "@/state/store";
import { TextButton } from "@/components/atoms/TextButton";
import { TextArea } from "@/components/atoms/TextArea";
import { Pressable } from "@/components/atoms/Pressable";
import { IconButton } from "@/components/atoms/IconButton";
import { Checkbox } from "@/components/atoms/Checkbox";
import { Button } from "@/components/atoms/Button";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { Icon } from "@/components/atoms/icons/Icon";
import { Card, groupHeadCls } from "@/components/molecules/RowGroup";
import { NoteRow, rowCls, rowHintCls, rowTitleCls } from "@/components/molecules/Row";
import { SearchField } from "@/components/molecules/SearchField";
import { type MemoryLibraryState } from "./use-memory-library";
import { LoadFailed } from "@/components/molecules/LoadFailed";

const LABEL_MAX = 60;
const FACT_MAX_CHARS = 1_000;
const WEEK_DAYS = 7;
const textCls = "text-label tracking-[0.015em]";
const rowEndCls = "flex h-9 w-14 shrink-0 items-center justify-end touch:w-18 touch:gap-4";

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

function SentenceField({ start, label, busy, error, onSave, onCancel }: { start: string; label: string; busy: boolean; error: string | null; onSave: (text: string) => Promise<void>; onCancel: () => void }) {
  const [text, setText] = useState(start);
  const [saving, setSaving] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const area = field.current;
    area?.focus();
    area?.setSelectionRange(area.value.length, area.value.length);
  }, []);
  const ready = Boolean(text.trim()) && text.trim() !== start.trim() && !busy;
  const save = async () => {
    if (!ready) return;
    setSaving(true);
    await onSave(text.trim());
    setSaving(false);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save();
  };
  const cancelOnEscape = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onCancel();
  };
  return (
    <>
      <form data-memory-field="" onSubmit={submit} className={cn(rowCls, "items-start max-sm:flex-wrap")}>
        <TextArea ref={field} grows rows={1} value={text} maxLength={FACT_MAX_CHARS} aria-label={label} onValueChange={setText}
          submitsWith="enter" onSubmit={() => void save()} onKeyDown={cancelOnEscape} className="flex-1 max-sm:basis-full" />
        <div className="ms-auto flex h-8 shrink-0 items-center gap-2 touch:h-11">
          <Button look="quiet" size="row" onClick={onCancel}>{t("common.cancel")}</Button>
          <Button look="primary" size="row" busy={saving} type="submit" disabled={!ready}>{t("common.save")}</Button>
        </div>
      </form>
      {error && <NoteRow tone="warn">{error}</NoteRow>}
    </>
  );
}

function Tick({ on, label, onPick }: { on: boolean; label: string; onPick: () => void }) {
  return <span className="flex" onClick={(event) => event.stopPropagation()}><Checkbox checked={on} aria-label={label} onCheckedChange={onPick} /></span>;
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
      <div ref={words} data-selectable="" data-row-title="" className={cn(rowTitleCls, "relative text-pretty wrap-anywhere max-sm:font-normal!", !open && "line-clamp-4")}>
        {fact.text}
        {long && !open && (
          <Pressable data-memory-more="" onClick={stop(() => setOpen(true))} className="absolute end-0 bottom-0 bg-[linear-gradient(90deg,transparent,var(--color-composer)_24px)] ps-7 text-ink-secondary ready:hover:text-ink rtl:bg-[linear-gradient(270deg,transparent,var(--color-composer)_24px)] max-sm:bg-[linear-gradient(90deg,transparent,var(--color-menu)_24px)] max-sm:rtl:bg-[linear-gradient(270deg,transparent,var(--color-menu)_24px)]">
            {t("botPanel.memories.more")}
          </Pressable>
        )}
      </div>
      {long && open && <TextButton data-memory-less="" onClick={stop(() => setOpen(false))} className="-ms-1.5">{t("botPanel.memories.less")}</TextButton>}
      <div data-row-hint="" className={rowHintCls}>{day}</div>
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
      <div className={cn(rowEndCls, !picking && "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 touch:opacity-100")}>
        {picking ? <Tick on={picked} label={clipped(fact.text)} onPick={onPick} /> : (
          <>
            <span className="flex"><IconButton square size="row" data-modal-action="change" label={t("botPanel.memories.changeOne", { memory: clipped(fact.text) })} disabled={busy} onClick={onChange}><Icon name="pencil" size={14} /></IconButton></span>
            <span className="flex"><IconButton square size="row" data-modal-action="forget" label={t("botPanel.memories.forgetOne", { memory: clipped(fact.text) })} disabled={busy} onClick={onForget}><Icon name="trash" size={14} /></IconButton></span>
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
  const { view, readFailed, askAgain, error, dismissError, working } = library;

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
        <h3 data-memory-heading="" data-settings-heading="" aria-live="polite" className={cn(groupHeadCls, "m-0 min-w-0 truncate tabular-nums")}>{heading}</h3>
        <div className="-me-1.5 flex shrink-0 items-center gap-1.5">
          {picked ? (
            <>
              <TextButton data-memory-action="select-all" disabled={!shown.length} onClick={() => setPicked(new Set(shown.map((fact) => fact.id)))}>{t("botPanel.memories.selectAll")}</TextButton>
              <TextButton data-memory-action="forget" disabled={!chosen.length || working} onClick={() => void forgetChosen()}>{t("botPanel.memories.forget")}</TextButton>
              <TextButton data-memory-action="cancel" onClick={() => setPicked(null)}>{t("common.cancel")}</TextButton>
            </>
          ) : (
            <>
              {view && readFailed && <TextButton data-memory-action="ask-again" onClick={() => void askAgain()}>{t("common.notRefreshed")}</TextButton>}
              {all.length > 0 && <TextButton data-memory-action="select" disabled={!shown.length} onClick={startPicking}>{t("botPanel.memories.select")}</TextButton>}
              <TextButton data-memory-action="add" disabled={!view} onClick={startAdding}>{t("common.add")}</TextButton>
            </>
          )}
        </div>
      </div>
      <SearchField value={query} onChange={setQuery} label={t("botPanel.memories.search")} />
      <div className="flex flex-col gap-2">
        {adding && (
          <Card data-memory-adding="" className="mt-0">
            <SentenceField start="" label={t("common.add")} busy={working} error={error} onSave={save} onCancel={() => setAdding(false)} />
          </Card>
        )}
        {!view ? (
          <Card className="mt-0">{readFailed ? <LoadFailed askAgain={askAgain}>{t("botPanel.memories.readFailed")}</LoadFailed> : <WaitingMemory />}</Card>
        ) : rows.length === 0 ? (
          <Card data-memory-none="" className="mt-0">
            <div className={cn(rowCls, textCls, "justify-between text-ink-secondary")}>
              <span className="min-w-0 [overflow-wrap:anywhere] max-sm:text-lead">
                {searching ? t("botPanel.memories.noMatch", { query: query.trim() }) : place === "shared" ? t("botPanel.memories.sharedEmpty") : t("botPanel.memories.empty", { name: bot.name })}
              </span>
              {searching && <Button size="row" onClick={() => setQuery("")}>{t("botPanel.memory.clearSearch")}</Button>}
            </div>
          </Card>
        ) : dayCards(rows, now).map((card) => (
          <Card key={Math.min(daysAgo(card[0]!.learnedAt, now), 2)} data-memory-day="" className="mt-0">
            {card.map((fact) => changing?.id === fact.id ? (
              <SentenceField key={fact.id} start={fact.text} label={t("botPanel.memories.changeOne", { memory: clipped(fact.text) })} busy={working} error={error}
                onSave={(text) => change(fact, text)} onCancel={() => setChanging(null)} />
            ) : (
              <MemoryRow key={fact.id} fact={fact} day={learnedOn(fact.learnedAt, now)} picked={picked ? picked.has(fact.id) : null} busy={working}
                onPick={() => toggle(fact.id)} onChange={() => startChanging(fact)} onForget={() => void library.forget(fact)} />
            ))}
          </Card>
        ))}
      </div>
      {error && !adding && changing === null && <Card className="mt-0"><NoteRow tone="warn">{error}</NoteRow></Card>}
    </section>
  );
}
