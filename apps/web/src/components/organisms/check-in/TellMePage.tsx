import { useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useCheckIn, useTellMeSaves, type TellMeSaves } from "@/state/server-data/check-in";
import type { Bot } from "@/state/store";
import { PROACTIVE_LINE_CHARS, type ProactivePrefs, type QuietHours } from "../../../../../../packages/shared/check-in";
import { TextField } from "@/components/atoms/TextField";
import { Trash2 } from "@/icons";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { Rows } from "@/components/molecules/RowGroup";
import { ItemRow, rowCls } from "@/components/molecules/Row";
import { Heading } from "@/components/molecules/Heading";
import { LoadFailed, NotRefreshed } from "@/components/molecules/LoadFailed";
import { BotSwitch } from "@/components/molecules/BotSwitch";
import { SavedTime } from "@/components/molecules/SavedFields";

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
      <Rows look="page">
        <form className={rowCls} onSubmit={(event) => { event.preventDefault(); if (lines && text.trim() && !saves.busy) void add(); }}>
          <TextField size="row" value={text} maxLength={PROACTIVE_LINE_CHARS} aria-labelledby={id} placeholder={t(`tellMe.${rule}.example`)} onValueChange={setText} className="flex-1" />
          <Button type="submit" size="row" busy={adding} disabled={!lines || !text.trim() || saves.busy}>{t("common.add")}</Button>
        </form>
        {!lines && <div aria-busy="true" className={rowCls} />}
        {lines?.length === 0 && <p className={cn(rowCls, "m-0 text-label text-ink-secondary")}>{t("tellMe.empty")}</p>}
        {lines?.map((line) => (
          <div key={line} data-tell-me-line={rule} className={rowCls}>
            <span data-selectable="" className="min-w-0 flex-1 text-pretty text-label text-ink [overflow-wrap:anywhere]">{line}</span>
            <IconButton size="tight" label={t("tellMe.remove", { line })} disabled={saves.busy} onClick={() => void saves.removeLine(rule, line)}><Trash2 size={14} /></IconButton>
          </div>
        ))}
      </Rows>
    </section>
  );
}

const FIRST_QUIET_HOURS: QuietHours = { from: "23:00", to: "07:00" };

function Quiet({ quiet, bot, saves }: { quiet: QuietHours | null | undefined; bot: Bot; saves: TellMeSaves }) {
  const set = (hours: QuietHours | null) => void saves.setQuiet(hours);
  return (
    <section aria-label={t("tellMe.quiet")}>
      <Rows look="page" className="mt-6">
        <ItemRow data-routine-row="quiet" title={t("tellMe.quiet")} hint={quiet === undefined ? "\u00a0" : t(quiet ? "tellMe.quiet.hint" : "tellMe.quiet.none")}>
          <BotSwitch color={bot.color} checked={Boolean(quiet)} disabled={quiet === undefined} aria-label={t("tellMe.quiet")} onClick={() => set(quiet ? null : FIRST_QUIET_HOURS)} />
        </ItemRow>
        {quiet && (
          <>
            <ItemRow data-routine-row="from" title={t("tellMe.quiet.from")}>
              <SavedTime key={quiet.from} value={quiet.from} label={t("tellMe.quiet.from")} onSave={(from) => { if (from) set({ ...quiet, from }); }} />
            </ItemRow>
            <ItemRow data-routine-row="to" title={t("tellMe.quiet.to")}>
              <SavedTime key={quiet.to} value={quiet.to} label={t("tellMe.quiet.to")} onSave={(to) => { if (to) set({ ...quiet, to }); }} />
            </ItemRow>
          </>
        )}
      </Rows>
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
        <h2 className="m-0 text-title font-semibold leading-6 text-ink">{t("checkIn.tell")}</h2>
        <p role={saves.error ? "alert" : undefined} className={cn("m-0 text-pretty text-label", saves.error ? "text-danger" : "text-ink-secondary")}>{saves.error ?? t("tellMe.about", { name: bot.name })}</p>
      </header>
      {!value && failed
        ? <Rows look="page" className="mt-4"><LoadFailed askAgain={askAgain}>{t("botPanel.memories.readFailed")}</LoadFailed></Rows>
        : <Parts prefs={value?.tellMe} bot={bot} saves={saves} end={<NotRefreshed of={{ failed, askAgain }} />} />}
    </div>
  );
}
