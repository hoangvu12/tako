import { useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { PROACTIVE_LINE_CHARS, type ProactivePrefs, type QuietHours } from "../../../../../packages/shared/check-in";
import { fieldCls, MemoryReadError, rowCls, TrashButton } from "../bot-panel/rows";
import { pillCls, Row, SavedTime, Surface } from "../routines/RoutineRows";
import { Heading } from "./Heading";
import { useCheckIn, useTellMeChange } from "./use-check-in";

type Change = ReturnType<typeof useTellMeChange>;

function Lines({ rule, lines, change }: { rule: "tell" | "never"; lines: string[]; change: Change }) {
  const [text, setText] = useState("");
  const id = `tell-me-${rule}`;
  const add = async () => { if (await change.add({ rule, text: text.trim() })) setText(""); };
  return (
    <section aria-labelledby={id}>
      <Heading id={id}>{t(`tellMe.${rule}`)}</Heading>
      <Surface className="mt-0">
        <form className={rowCls} onSubmit={(event) => { event.preventDefault(); if (text.trim() && !change.busy) void add(); }}>
          <input value={text} maxLength={PROACTIVE_LINE_CHARS} aria-labelledby={id} placeholder={t(`tellMe.${rule}.example`)} onChange={(event) => setText(event.target.value)} className={cn(fieldCls, "in-[.tako-mobile]:h-9 in-[.tako-mobile]:text-[16px]")} />
          <button type="submit" disabled={change.busy || !text.trim()} className={pillCls}>{t("common.add")}</button>
        </form>
        {lines.length === 0 && <p className={cn(rowCls, "m-0 text-[13px] leading-[18px] text-ink-secondary")}>{t("tellMe.empty")}</p>}
        {lines.map((line) => (
          <div key={line} data-tell-me-line={rule} className={rowCls}>
            <span data-selectable="" className="min-w-0 flex-1 text-pretty text-[13px] leading-[18px] text-ink [overflow-wrap:anywhere]">{line}</span>
            <TrashButton label={t("tellMe.remove", { line })} disabled={change.busy} onClick={() => void change.remove({ rule, text: line })} />
          </div>
        ))}
      </Surface>
    </section>
  );
}

function Quiet({ quiet, change }: { quiet: QuietHours | null; change: Change }) {
  const [typed, setTyped] = useState<QuietHours>({ from: "", to: "" });
  const hours = quiet ?? typed;
  const save = (next: Partial<QuietHours>) => {
    const { from, to } = { ...hours, ...next };
    if (!quiet) setTyped({ from, to });
    if (from && to) void change.add({ rule: "quiet", text: `${from} to ${to}` });
  };
  const hint = quiet ? "tellMe.quiet.hint" : !typed.from === !typed.to ? "tellMe.quiet.none" : "tellMe.quiet.oneTime";
  return (
    <section aria-labelledby="tell-me-quiet">
      <Heading id="tell-me-quiet">{t("tellMe.quiet")}</Heading>
      <Surface className="mt-0">
        <Row name="from" label={t("tellMe.quiet.from")} hint={t(hint)}>
          <SavedTime key={quiet?.from} value={hours.from} mayBeEmpty={!quiet} label={t("tellMe.quiet.from")} onSave={(from) => save({ from: from ?? "" })} />
        </Row>
        <Row name="to" label={t("tellMe.quiet.to")}>
          <button type="button" disabled={!quiet || change.busy} onClick={() => void change.remove({ rule: "quiet" })} className={pillCls}>{t("tellMe.quiet.clear")}</button>
          <SavedTime key={quiet?.to} value={hours.to} mayBeEmpty={!quiet} label={t("tellMe.quiet.to")} onSave={(to) => save({ to: to ?? "" })} />
        </Row>
      </Surface>
    </section>
  );
}

function Parts({ prefs, change }: { prefs: ProactivePrefs; change: Change }) {
  return (
    <>
      <Lines rule="tell" lines={prefs.tell} change={change} />
      <Lines rule="never" lines={prefs.never} change={change} />
      <Quiet key={prefs.quiet ? "set" : "none"} quiet={prefs.quiet} change={change} />
    </>
  );
}

export function TellMePage({ bot }: { bot: Bot }) {
  const { view, failed, readAgain } = useCheckIn();
  const change = useTellMeChange();
  return (
    <div data-tell-me="">
      <header className="px-3.5">
        <h2 className="m-0 text-[17px] font-semibold leading-6 text-ink">{t("checkIn.tell")}</h2>
        <p role={change.error ? "alert" : undefined} className={cn("m-0 text-pretty text-[13px] leading-[18px]", change.error ? "text-danger" : "text-ink-secondary")}>{change.error ?? t("tellMe.about", { name: bot.name })}</p>
      </header>
      {view ? <Parts prefs={view.tellMe} change={change} /> : failed && <Surface><MemoryReadError readAgain={readAgain} /></Surface>}
    </div>
  );
}
