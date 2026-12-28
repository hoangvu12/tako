import { useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useCheckIn, useTellMeSaves, type TellMeSaves } from "@/state/server-data/check-in";
import type { Bot } from "@/state/store";
import { PROACTIVE_LINE_CHARS, type ProactivePrefs, type QuietHours } from "../../../../../../packages/shared/check-in";
import { TextField } from "@/components/atoms/TextField";
import { Button } from "@/components/atoms/Button";
import { BotSwitch, LabelAction, MemoryReadError, rowCls, TrashButton } from "@/components/molecules/rows";
import { Row, SavedTime, Surface } from "@/components/molecules/RoutineRows";
import { Heading } from "@/components/molecules/Heading";

function Lines({ rule, lines, saves, end }: { rule: "tell" | "never"; lines: string[] | undefined; saves: TellMeSaves; end?: ReactNode }) {
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const id = `tell-me-${rule}`;
  const add = async () => {
    setAdding(true);
    if (await saves.addLine(rule, text.trim())) setText("");
    setAdding(false);
  };
  return (
    <section aria-labelledby={id}>
      <Heading id={id} end={end}>{t(`tellMe.${rule}`)}</Heading>
      <Surface className="mt-0">
        <form className={rowCls} onSubmit={(event) => { event.preventDefault(); if (lines && text.trim() && !saves.busy) void add(); }}>
          <TextField size="row" value={text} maxLength={PROACTIVE_LINE_CHARS} aria-labelledby={id} placeholder={t(`tellMe.${rule}.example`)} onValueChange={setText} className="flex-1" />
          <Button type="submit" size="row" busy={adding} disabled={!lines || !text.trim() || saves.busy}>{t("common.add")}</Button>
        </form>
        {!lines && <div aria-busy="true" className={rowCls} />}
        {lines?.length === 0 && <p className={cn(rowCls, "m-0 text-[13px] leading-[18px] text-ink-secondary")}>{t("tellMe.empty")}</p>}
        {lines?.map((line) => (
          <div key={line} data-tell-me-line={rule} className={rowCls}>
            <span data-selectable="" className="min-w-0 flex-1 text-pretty text-[13px] leading-[18px] text-ink [overflow-wrap:anywhere]">{line}</span>
            <TrashButton label={t("tellMe.remove", { line })} disabled={saves.busy} onClick={() => void saves.removeLine(rule, line)} />
          </div>
        ))}
      </Surface>
    </section>
  );
}

const FIRST_QUIET_HOURS: QuietHours = { from: "23:00", to: "07:00" };

function Quiet({ quiet, bot, saves }: { quiet: QuietHours | null | undefined; bot: Bot; saves: TellMeSaves }) {
  const set = (hours: QuietHours | null) => void saves.setQuiet(hours);
  return (
    <section aria-label={t("tellMe.quiet")}>
      <Surface className="mt-6">
        <Row name="quiet" label={t("tellMe.quiet")} hint={quiet === undefined ? "\u00a0" : t(quiet ? "tellMe.quiet.hint" : "tellMe.quiet.none")}>
          <BotSwitch color={bot.color} checked={Boolean(quiet)} disabled={quiet === undefined} aria-label={t("tellMe.quiet")} onClick={() => set(quiet ? null : FIRST_QUIET_HOURS)} />
        </Row>
        {quiet && (
          <>
            <Row name="from" label={t("tellMe.quiet.from")}>
              <SavedTime key={quiet.from} value={quiet.from} label={t("tellMe.quiet.from")} onSave={(from) => { if (from) set({ ...quiet, from }); }} />
            </Row>
            <Row name="to" label={t("tellMe.quiet.to")}>
              <SavedTime key={quiet.to} value={quiet.to} label={t("tellMe.quiet.to")} onSave={(to) => { if (to) set({ ...quiet, to }); }} />
            </Row>
          </>
        )}
      </Surface>
    </section>
  );
}

function Parts({ prefs, bot, saves, end }: { prefs: ProactivePrefs | undefined; bot: Bot; saves: TellMeSaves; end: ReactNode }) {
  return (
    <>
      <Lines rule="tell" lines={prefs?.tell} saves={saves} end={end} />
      <Lines rule="never" lines={prefs?.never} saves={saves} />
      <Quiet quiet={prefs?.quiet} bot={bot} saves={saves} />
    </>
  );
}

export function TellMePage({ bot }: { bot: Bot }) {
  const { value, failed, askAgain } = useCheckIn();
  const saves = useTellMeSaves();
  return (
    <div data-tell-me="">
      <header className="px-3.5">
        <h2 className="m-0 text-[17px] font-semibold leading-6 text-ink">{t("checkIn.tell")}</h2>
        <p role={saves.error ? "alert" : undefined} className={cn("m-0 text-pretty text-[13px] leading-[18px]", saves.error ? "text-danger" : "text-ink-secondary")}>{saves.error ?? t("tellMe.about", { name: bot.name })}</p>
      </header>
      {!value && failed
        ? <Surface><MemoryReadError readAgain={askAgain} /></Surface>
        : <Parts prefs={value?.tellMe} bot={bot} saves={saves} end={failed && <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction>} />}
    </div>
  );
}
