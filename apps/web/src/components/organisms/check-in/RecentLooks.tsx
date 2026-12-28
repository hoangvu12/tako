import { useState } from "react";

import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { AlertTriangle, ChevronRight } from "@/icons";
import { buttonCls, LabelAction, rowCls } from "@/components/molecules/rows";
import { Surface } from "@/components/molecules/RoutineRows";
import type { CheckInLook, CheckInView } from "../../../../../../packages/shared/check-in";
import { lookCost, lookDetail, lookWhen, outcomeLine } from "./look-lines";
import { Heading } from "@/components/molecules/Heading";

const RECENT_LOOKS = 3;
const quietRowCls = cn(rowCls, "text-[13px] leading-[18px] text-ink-secondary");
const pressRowCls = "w-full cursor-pointer text-start hover:bg-ink/[0.035] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";
const TONE: Record<CheckInLook["outcome"]["kind"], string> = { told: "text-ink", quiet: "text-ink-secondary", failed: "text-ink-secondary", paused: "text-ink-secondary", skipped: "text-ink-tertiary" };

export function RecentLooks({ view, failed, askAgain }: { view: CheckInView | null; failed: boolean; askAgain: () => Promise<void> }) {
  const [all, setAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  const looks = view?.looks ?? [];
  return (
    <section data-check-in-looks="" aria-labelledby="check-in-looks">
      <Heading id="check-in-looks" end={view && failed ? <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction> : looks.length > 0 && t("checkIn.recent.week", { amount: lookCost(view!.weekUsd) })}>{t("checkIn.recent")}</Heading>
      <Surface className="mt-0 [--row-min:40px]">
        {failed && !view && (
          <div role="alert" className={quietRowCls}>
            <span className="min-w-0 flex-1 text-warning">{t("checkIn.recent.unread")}</span>
            <button type="button" className={buttonCls} disabled={trying} onClick={() => { setTrying(true); void askAgain().finally(() => setTrying(false)); }}>{t("common.tryAgain")}</button>
          </div>
        )}
        {!failed && !view && <div aria-busy="true" className={quietRowCls} />}
        {view && looks.length === 0 && <div className={quietRowCls}>{t("checkIn.recent.none")}</div>}
        {looks.length > 0 && (
          <ul className="contents">
            {(all ? looks : looks.slice(0, RECENT_LOOKS)).map((look) => (
              <Look key={look.id} look={look} open={look.id === openId} onToggle={() => setOpenId(look.id === openId ? null : look.id)} />
            ))}
          </ul>
        )}
        {!all && looks.length > RECENT_LOOKS && <button type="button" data-check-in-action="all-looks" onClick={() => setAll(true)} className={cn(quietRowCls, pressRowCls)}>{t("routines.runs.all", { count: looks.length })}</button>}
      </Surface>
    </section>
  );
}

function Look({ look, open, onToggle }: { look: CheckInLook; open: boolean; onToggle: () => void }) {
  const text = outcomeLine(look);
  const detailId = `check-in-look-${look.id}`;
  return (
    <li data-check-in-look={look.outcome.kind} className={cn("list-none", open && "bg-ink/[0.035]")}>
      <button type="button" aria-expanded={open} aria-controls={open ? detailId : undefined} onClick={onToggle}
        className={cn(rowCls, pressRowCls, "grid grid-cols-[100px_minmax(0,1fr)_auto_14px] gap-x-2.5 text-[13px] leading-[18px] tabular-nums @max-[420px]:grid-cols-[minmax(0,1fr)_auto_14px] @max-[420px]:gap-y-0", TONE[look.outcome.kind])}>
        <time dateTime={new Date(look.at).toISOString()} title={new Date(look.at).toLocaleString(activeLocale(), { dateStyle: "long", timeStyle: "short" })}
          className="whitespace-nowrap text-ink-tertiary @max-[420px]:col-start-1 @max-[420px]:row-start-2 @max-[420px]:text-[12px] @max-[420px]:leading-4">{lookWhen(look.at)}</time>
        <span className="flex min-w-0 items-center gap-1.5" title={text}>
          {look.outcome.kind === "failed" && <AlertTriangle size={14} aria-hidden="true" className="shrink-0 -translate-y-px text-warning" />}
          <span className="min-w-0 truncate">{text}</span>
        </span>
        <span className="text-end text-ink-tertiary">{lookCost(look.costUsd)}</span>
        <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 -translate-y-px text-ink-tertiary", open ? "rotate-90" : "rtl:-scale-x-100")} />
      </button>
      {open && (
        <dl id={detailId} className="m-0 grid grid-cols-[100px_minmax(56px,auto)_minmax(0,1fr)] gap-x-2.5 gap-y-1 px-3.5 pb-3 text-[13px] leading-[18px] text-ink-secondary @max-[420px]:grid-cols-[minmax(56px,auto)_minmax(0,1fr)]">
          {lookDetail(look).map(({ name, lines }) => (
            <div key={name} className="contents">
              <dt className="col-start-2 text-ink-tertiary @max-[420px]:col-start-1">{name}</dt>
              <dd className="col-start-3 m-0 min-w-0 wrap-anywhere @max-[420px]:col-start-2">{lines.map((line) => <div key={line}>{line}</div>)}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}
