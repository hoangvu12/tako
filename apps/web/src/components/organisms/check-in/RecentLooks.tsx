import { useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { AlertTriangle, ChevronRight } from "@/icons";
import { Pressable } from "@/components/atoms/Pressable";
import { Rows } from "@/components/molecules/RowGroup";
import { rowCls } from "@/components/molecules/Row";
import type { CheckInLook, CheckInView } from "../../../../../../packages/shared/check-in";
import { lookCost, lookDetail, lookWhen, outcomeLine } from "./look-lines";
import { Heading } from "@/components/molecules/Heading";
import { NotRefreshed, UntilLoaded } from "@/components/molecules/LoadFailed";

const RECENT_LOOKS = 3;
const quietRowCls = cn(rowCls, "text-label text-ink-secondary in-[.tako-mobile]:text-lead");
const TONE: Record<CheckInLook["outcome"]["kind"], string> = { told: "text-ink", waits: "text-ink-secondary", did: "text-ink-secondary", quiet: "text-ink-secondary", failed: "text-ink-secondary", paused: "text-ink-secondary", skipped: "text-ink-tertiary" };

interface Looks {
  view: CheckInView | null;
  failed: boolean;
  askAgain: () => Promise<void>;
}

export function RecentLooks(looks: Looks) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <LooksList {...looks} end={looks.view && t("checkIn.recent.week", { amount: lookCost(looks.view.weekUsd) })}>
      {(look) => <Look key={look.id} look={look} open={look.id === openId} onToggle={() => setOpenId(look.id === openId ? null : look.id)} />}
    </LooksList>
  );
}

export function LooksList({ view, failed, askAgain, end, children }: Looks & { end?: ReactNode; children: (look: CheckInLook) => ReactNode }) {
  const [all, setAll] = useState(false);
  const looks = view?.looks ?? [];
  return (
    <section data-check-in-looks="" aria-labelledby="check-in-looks">
      <Heading id="check-in-looks" end={view && failed ? <NotRefreshed of={{ failed, askAgain }} /> : looks.length > 0 && end}>{t("checkIn.recent")}</Heading>
      <Rows look="page" className="[--row-min:40px]">
        {!view && <UntilLoaded of={{ failed, askAgain }} failure={t("checkIn.recent.unread")} />}
        {view && looks.length === 0 && <div className={cn(quietRowCls, "in-[.tako-mobile]:text-body")}>{t("checkIn.recent.none")}</div>}
        {looks.length > 0 && (
          <ul className="contents">{(all ? looks : looks.slice(0, RECENT_LOOKS)).map(children)}</ul>
        )}
        {!all && looks.length > RECENT_LOOKS && <Pressable look="row" data-check-in-action="all-looks" onClick={() => setAll(true)} className={quietRowCls}>{t("routines.runs.all", { count: looks.length })}</Pressable>}
      </Rows>
    </section>
  );
}

function Look({ look, open, onToggle }: { look: CheckInLook; open: boolean; onToggle: () => void }) {
  const text = outcomeLine(look);
  const detailId = `check-in-look-${look.id}`;
  return (
    <li data-check-in-look={look.outcome.kind} className={cn("list-none", open && "bg-ink/[0.035]")}>
      <Pressable look="row" aria-expanded={open} aria-controls={open ? detailId : undefined} onClick={onToggle}
        className={cn(rowCls, "grid grid-cols-[100px_minmax(0,1fr)_auto_14px] gap-x-2.5 text-label tabular-nums @max-[420px]:grid-cols-[minmax(0,1fr)_auto_14px] @max-[420px]:gap-y-0", TONE[look.outcome.kind])}>
        <time dateTime={new Date(look.at).toISOString()} title={new Date(look.at).toLocaleString(activeLocale(), { dateStyle: "long", timeStyle: "short" })}
          className="whitespace-nowrap text-ink-tertiary @max-[420px]:col-start-1 @max-[420px]:row-start-2 @max-[420px]:text-small">{lookWhen(look.at)}</time>
        <span className="flex min-w-0 items-center gap-1.5" title={text}>
          {look.outcome.kind === "failed" && <AlertTriangle size={14} aria-hidden="true" className="shrink-0 -translate-y-px text-warning" />}
          <span className="min-w-0 truncate">{text}</span>
        </span>
        <span className="text-end text-ink-tertiary">{lookCost(look.costUsd)}</span>
        <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 -translate-y-px text-ink-tertiary", open ? "rotate-90" : "rtl:-scale-x-100")} />
      </Pressable>
      {open && (
        <dl id={detailId} className="m-0 grid grid-cols-[100px_minmax(56px,auto)_minmax(0,1fr)] gap-x-2.5 gap-y-1 px-3.5 pb-3 text-label text-ink-secondary @max-[420px]:grid-cols-[minmax(56px,auto)_minmax(0,1fr)]">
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
