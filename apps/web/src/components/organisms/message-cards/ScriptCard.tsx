import { useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, Code, Mail, TriangleAlert, X } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { scriptQuestion } from "@/lib/script-list";
import { useStore, type Bot, type OptionCardData } from "@/state/store";
import { botsOf, scriptListDone, scriptListNothingDone, scriptListToDo, type ScriptListItem, type ScriptWords } from "../../../../../../packages/shared/script-list";
import { AskDetail, CardSettledRow } from "./AskCard";
import { BotAvatar } from "@/components/atoms/Avatar";
import { useHighlightedCode } from "@/components/organisms/chat/CodeBlock";
import { appLogo } from "@/components/organisms/connect-apps/logos";

const FACTS_SHOWN = 3;
const CODE_LINES_SHOWN = 6;
const ROWS_IN_FULL = 3;
const FACES_SHOWN = 16;
const ROW = "grid min-h-10 w-full items-center rounded-[10px] px-2 text-start text-[14px] leading-5 text-ink";
const OPENS = "enabled:hover:bg-ink/[0.05] focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-focus";

interface Row { key: string; name: string; aside?: string; middle?: string; bot?: { id: string; name: string }; facts?: string[]; detail?: string; state?: ScriptListItem["state"]; error?: string }

const counted = (kind: "scriptCard.lines" | "scriptCard.moreLines" | "server.scriptList.facts", count: number) => t(`${kind}.${count === 1 ? "one" : "other"}`, { count });

function addressee(to: string): Pick<Row, "name" | "aside"> {
  const named = /^\s*"?([^"<]+?)"?\s*<([^>]+)>\s*$/.exec(to);
  return named ? { name: named[1]!, aside: named[2]! } : { name: to };
}

function rowOf(item: ScriptListItem, index: number): Row {
  const { what, title, text, name, bot, email, state, error } = item;
  const own = { key: String(index), ...(state ? { state } : {}), ...(error ? { error } : {}) };
  if (email) return { ...own, ...addressee(email.to), middle: email.subject, detail: text };
  if (what === "bots" && name) return { ...own, name, bot };
  if (name) return { ...own, name, bot, detail: text };
  return { ...own, name: title, bot, middle: text.split("\n")[0], detail: text };
}

function rowsOf(items: readonly ScriptListItem[]): Row[] {
  const rows: Row[] = [], ofBot = new Map<string, string[]>();
  items.forEach((item, index) => {
    const { what, bot, name, names } = item, failed = item.state === "failed" || item.state === "unknown";
    if (what !== "facts" || !bot || failed) return rows.push(rowOf(item, index));
    const facts = ofBot.get(bot.id) ?? [];
    if (!facts.length) {
      ofBot.set(bot.id, facts);
      rows.push({ key: bot.id, name: bot.name, bot, facts, ...(item.state ? { state: item.state } : {}) });
    }
    facts.push(...(names ?? [name ?? item.title]));
  });
  return rows;
}

function onlyApp(items: readonly ScriptListItem[]): string | undefined {
  const apps = new Set(items.map(({ app }) => app));
  return apps.size === 1 ? [...apps][0] : undefined;
}

function useFace(): (bot: { id: string; name: string }, size: number, motionKey?: number) => ReactNode {
  const { state } = useStore();
  return (bot, size, motionKey = 0) => {
    const known = state.bots.find(({ id }) => id === bot.id);
    return known && <BotAvatar bot={known} state="happy" size={size} animated={false} motion="none" motionKey={motionKey} label="" />;
  };
}

function LogoOf({ app, size }: { app: string | undefined; size: number }) {
  const logo = appLogo(app);
  return logo ? <img src={logo.src} alt="" draggable={false} width={size} height={size} className="max-w-none shrink-0 object-contain" /> : null;
}

function Faces({ items, asker }: { items: readonly ScriptListItem[]; asker?: Bot }) {
  const face = useFace(), app = onlyApp(items), bots = botsOf(items).toReversed();
  if (appLogo(app)) return <div className="flex"><LogoOf app={app} size={32} /></div>;
  if (items.length && items.every(({ what }) => what === "emails")) return <div className="flex size-8 items-center text-ink-secondary"><Mail size={24} aria-hidden="true" /></div>;
  const shown = bots.length ? bots.slice(-FACES_SHOWN) : asker ? [asker] : [];
  return (
    <div className="flex h-8">
      {shown.map((bot, index) => (
        <span key={bot.id} className={cn("size-8 shrink-0 rounded-full bg-(--script-card) shadow-[0_0_0_2px_var(--script-card)]", index > 0 && "-ms-2")}>{face(bot, 32, index)}</span>
      ))}
    </div>
  );
}

function ListRow({ row, open, onToggle, faces, columns }: { row: Row; open: boolean; onToggle(): void; faces: boolean; columns: string }) {
  const face = useFace(), [every, setEvery] = useState(false);
  const { facts, detail } = row, opens = Boolean(facts?.length || detail);
  const shown = every ? facts : facts?.slice(0, FACTS_SHOWN), left = (facts?.length ?? 0) - (shown?.length ?? 0);
  return (
    <li>
      <button type="button" disabled={!opens} aria-expanded={opens ? open : undefined} onClick={onToggle} style={{ gridTemplateColumns: columns }} className={cn(ROW, OPENS, faces ? "gap-2.5" : "gap-3")}>
        {faces && <span className="flex size-6 shrink-0">{row.bot && face(row.bot, 24)}</span>}
        <span dir="auto" className="min-w-0 truncate font-medium">{row.name}{row.aside && <span className="ms-2 text-[13px] font-normal leading-[18px] text-ink-tertiary">{row.aside}</span>}</span>
        <span dir="auto" className="min-w-0 truncate tabular-nums text-ink-secondary">{facts ? counted("server.scriptList.facts", facts.length) : row.middle}</span>
        {opens && <ChevronRight size={14} aria-hidden="true" className={cn("text-ink-tertiary", open ? "rotate-90" : "rtl:-scale-x-100")} />}
      </button>
      {open && (
        <div dir="auto" className={cn("break-words pb-2 pe-[30px] text-[13px] leading-[22px] text-ink-secondary", faces ? "ps-[42px]" : "ps-2")}>
          {shown?.map((fact, index) => <p key={index}>{fact}</p>)}
          {left > 0 && <button type="button" onClick={() => setEvery(true)} className="text-ink-tertiary hover:text-ink-secondary">{t("scriptCard.more", { count: left })}</button>}
          {detail && <p className="whitespace-pre-wrap">{detail}</p>}
        </div>
      )}
    </li>
  );
}

function WhatItDoes({ items }: { items: readonly ScriptListItem[] }) {
  const [openRow, setOpenRow] = useState<string>();
  const rows = rowsOf(items), faces = rows.some(({ bot }) => bot), many = rows.length > ROWS_IN_FULL;
  const wide = rows.some(({ middle }) => middle);
  const columns = [...(faces ? ["24px"] : []), ...(wide ? ["minmax(0,300px)", "minmax(0,1fr)"] : ["minmax(0,1fr)", "auto"]), "14px"].join(" ");
  return (
    <ul tabIndex={many ? 0 : undefined} className={cn("mx-2 mt-2.5", many && "overflow-y-auto overscroll-contain pb-[30px] [mask-image:linear-gradient(to_bottom,black_calc(100%-30px),transparent)]", many && (openRow ? "h-[228px]" : "h-[140px]"))}>
      {rows.map((row) => <ListRow key={row.key} row={row} faces={faces} columns={columns} open={openRow === row.key} onToggle={() => setOpenRow(openRow === row.key ? undefined : row.key)} />)}
    </ul>
  );
}

function BotSays({ title, steps, name }: Pick<ScriptWords, "title" | "steps"> & { name: string }) {
  return (
    <div className="mx-4 mt-3.5 text-[14px] leading-5 text-ink">
      <p className="text-[13px] leading-[18px] text-ink-tertiary">{t("scriptCard.says", { name })}</p>
      <p dir="auto" className="mt-1 break-words font-medium">{title}</p>
      {steps && (
        <ol className="mt-1">
          {steps.map((step, index) => (
            <li key={index} className="flex min-h-7 items-center gap-2.5">
              <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center rounded-full bg-(--card-fill) text-[12px] leading-4 tabular-nums text-ink-secondary">{index + 1}</span>
              <span dir="auto" className="min-w-0 break-words">{step}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ScriptCode({ code }: { code: string }) {
  const [whole, setWhole] = useState(false);
  const lines = code.split("\n"), left = whole ? 0 : lines.length - CODE_LINES_SHOWN;
  const shown = left > 0 ? lines.slice(0, CODE_LINES_SHOWN).join("\n") : code;
  const markup = useHighlightedCode(shown, "js");
  const text = "overflow-x-auto font-mono text-[13px] leading-5 text-ink [&_pre]:m-0 [&_pre]:!bg-transparent [&_pre]:p-0";
  return (
    <div dir="ltr" className="rounded-[12px] bg-(--card-code-fill) px-3.5 pb-1.5 pt-2.5">
      {markup ? <div className={text} dangerouslySetInnerHTML={markup} /> : <pre className={text}>{shown}</pre>}
      {left > 0 && (
        <button type="button" onClick={() => setWhole(true)} className="flex h-7 items-center gap-1 text-[13px] leading-[18px] text-ink-tertiary hover:text-ink-secondary">
          {counted("scriptCard.moreLines", left)}<ChevronDown size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function ViewScript({ script, inRecord = false }: { script: ScriptWords; inRecord?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className={inRecord ? "-mx-2 mt-1.5" : "mx-2 mt-2"}>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(ROW, OPENS, inRecord ? "min-h-8 grid-cols-[14px_auto_1fr_14px] gap-2" : "grid-cols-[24px_auto_1fr_14px] gap-2.5")}>
          <span className="flex justify-center text-ink-secondary"><Code size={inRecord ? 14 : 16} aria-hidden="true" /></span>
          <span className="font-medium">{t("scriptCard.view")}</span>
          <span className="tabular-nums text-ink-secondary">{counted("scriptCard.lines", script.code.split("\n").length)}</span>
          <ChevronRight size={14} aria-hidden="true" className={cn("text-ink-tertiary", open ? "rotate-90" : "rtl:-scale-x-100")} />
        </button>
      </div>
      {open && (
        <div className={inRecord ? "mt-1" : "mx-4"}>
          <ScriptCode code={script.code} />
          {script.first && <div className="mt-3 text-[13px] leading-[18px] text-ink-tertiary">{t("scriptCard.startsWith")}<AskDetail text={script.first} mono /></div>}
        </div>
      )}
    </>
  );
}

function noteOf(items: readonly ScriptListItem[]): string | undefined {
  const kinds = new Set(items.map(({ what }) => what));
  if (kinds.has("bots") || kinds.has("chats")) return t("scriptCard.deletedForGood");
  if (kinds.has("emails")) return t("scriptCard.sentEmailForGood");
  return kinds.has("messages") ? t("scriptCard.sentMessageForGood") : undefined;
}

export function ScriptCard({ card, script, asker, name, pager, actions }: { card: OptionCardData; script: ScriptWords; asker?: Bot; name: string; pager?: ReactNode; actions?: ReactNode }) {
  const items = card.scriptList?.items ?? [], note = noteOf(items);
  return (
    <div role="region" aria-label={t("approval.aria.pending")} data-ask-card="approval" className="[--script-card:var(--color-composer)]">
      <div data-approval-body="" className="max-h-[calc(100dvh-14rem)] min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="px-4 pt-4">
          <Faces items={items} asker={asker} />
          <h3 dir="auto" aria-live="polite" className="mt-3 break-words text-[20px] font-semibold leading-[26px] text-ink">{scriptQuestion(card, name)}</h3>
          {card.held && (
            <p className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-[18px] text-warning">
              <TriangleAlert size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>{card.held}</span>
            </p>
          )}
        </div>
        {items.length > 0 && <WhatItDoes items={items} />}
        <BotSays title={script.title} steps={script.steps} name={name} />
        <ViewScript script={script} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 p-4">{pager}{note && <p className="me-auto text-[13px] leading-[18px] text-ink-tertiary">{note}</p>}{actions}</div>
    </div>
  );
}

const MARK: Record<NonNullable<Row["state"]>, ReactNode> = {
  done: <Check size={13} strokeWidth={2.4} className="shrink-0 text-success" aria-hidden="true" />,
  running: <span className="size-[13px] shrink-0" />,
  failed: <X size={13} className="shrink-0 text-danger" aria-hidden="true" />,
  unknown: <TriangleAlert size={13} className="shrink-0 text-warning" aria-hidden="true" />,
};

function RecordRow({ row }: { row: Row }) {
  const why = row.state === "unknown" ? t("scriptList.unknown") : row.error;
  return (
    <li className="py-1.5 text-[14px] leading-5 text-ink">
      <span className="flex items-center gap-2">
        {row.state && MARK[row.state]}
        <span dir="auto" className="min-w-0 truncate">{row.name}</span>
        <span dir="auto" className="min-w-0 truncate text-ink-tertiary">{row.facts ? counted("server.scriptList.facts", row.facts.length) : row.aside ?? row.middle}</span>
      </span>
      {why && <span dir="auto" className="block break-words ps-[21px] text-[13px] leading-[18px] text-ink-secondary">{why}</span>}
    </li>
  );
}

const cameToNothing = ({ state }: ScriptListItem) => state === "failed" || state === "unknown";

function outcomeOf(items: readonly ScriptListItem[], answered: string | undefined): { summary: string; title: string; note?: string; failed?: true } {
  const toDo = scriptListToDo(items, t);
  if (answered === "deny") return { summary: t("scriptCard.denied", { what: toDo }), title: toDo, note: scriptListNothingDone(items, t) };
  if (answered !== "allow") return { summary: t("scriptList.gone"), title: toDo };
  const done = items.filter(({ state }) => state === "done"), missed = items.filter(cameToNothing).length;
  if (done.length + missed < items.length) return { summary: t("scriptList.running", { done: done.length, count: items.length }), title: toDo };
  const words = [...(done.length ? [scriptListDone(done, t)] : []), ...(missed ? [t("scriptCard.notDone", { count: missed })] : [])].join(" · ");
  return { summary: words, title: words, ...(missed ? { failed: true } : {}) };
}

export function ScriptRecord({ card, items, script, name }: { card: OptionCardData; items: readonly ScriptListItem[]; script: ScriptWords; name: string }) {
  const { summary, title, note, failed } = outcomeOf(items, card.answered), app = onlyApp(items);
  const rows = rowsOf([...items.filter(cameToNothing), ...items.filter((item) => !cameToNothing(item))]);
  return (
    <CardSettledRow key={failed ? "failed" : "well"} tone={failed ? "failed" : card.answered === "allow" ? "done" : "closed"}
      icon={appLogo(app) ? <LogoOf app={app} size={20} /> : <Code size={13} />} label={(appLogo(app) && app) || t("scriptCard.by", { name })} summary={summary}
      title={title} detail={
        <>
          {note && <p>{note}</p>}
          <ul className="mt-1.5 max-h-[272px] overflow-y-auto overscroll-contain">{rows.map((row) => <RecordRow key={row.key} row={row} />)}</ul>
          <ViewScript script={script} inRecord />
        </>
      } />
  );
}
