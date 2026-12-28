import { useState } from "react";

import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { Pressable } from "@/components/atoms/Pressable";
import { Heading } from "@/components/molecules/Heading";
import { HistoryRow } from "@/components/molecules/HistoryRow";
import { NotRefreshed, UntilLoaded } from "@/components/molecules/LoadFailed";
import { rowCls } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import type { CheckInLook, CheckInView } from "../../../../../../packages/shared/check-in";
import { lookCost, lookDetail, lookWhen, outcomeLine, skippedTimes, skipsTogether } from "./look-lines";

const RECENT_LOOKS = 3;
const quietRowCls = cn(rowCls, "text-label text-ink-secondary in-[.tako-mobile]:text-lead");

function LookRow({ looks, showsCost, open, onToggle }: { looks: CheckInLook[]; showsCost: boolean; open: boolean; onToggle: () => void }) {
  const look = looks[0]!, isMany = looks.length > 1;
  const details = isMany ? [{ name: t("checkIn.detail.skipped"), lines: [skippedTimes(looks)] }] : lookDetail(look);
  return (
    <HistoryRow
      when={<time dateTime={new Date(look.at).toISOString()} title={new Date(look.at).toLocaleString(activeLocale(), { dateStyle: "long", timeStyle: "short" })}>{lookWhen(look.at)}</time>}
      title={isMany ? t("checkIn.outcome.nothingNewMany", { count: looks.length }) : outcomeLine(look)}
      quiet={look.outcome.kind !== "told"}
      failed={look.outcome.kind === "failed"}
      value={showsCost ? lookCost(look.costUsd) : undefined}
      details={details.map(({ name, lines }) => ({ name, text: lines.map((line, at) => <div key={at}>{line}</div>) }))}
      open={open}
      onToggle={onToggle}
    />
  );
}

export function RecentLooks({ view, failed, askAgain, showsCost = false }: { view: CheckInView | null; failed: boolean; askAgain: () => Promise<void>; showsCost?: boolean }) {
  const [all, setAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const lines = skipsTogether(view?.looks ?? []), running = view?.running;
  const week = showsCost && view && lines.length > 0 && t("checkIn.recent.week", { amount: lookCost(view.weekUsd) });
  return (
    <section data-check-in-looks="" aria-labelledby="check-in-looks">
      <Heading id="check-in-looks" end={view && failed ? <NotRefreshed of={{ failed, askAgain }} /> : week}>{t("checkIn.recent")}</Heading>
      <Rows look="page" className="[--row-min:40px]">
        {!view && <UntilLoaded of={{ failed, askAgain }} failure={t("checkIn.recent.unread")} />}
        {view && !running && lines.length === 0 && <div className={cn(quietRowCls, "in-[.tako-mobile]:text-body")}>{t("checkIn.recent.none")}</div>}
        {running && <div role="status" className={quietRowCls}>{t("checkIn.recent.now")}</div>}
        {lines.length > 0 && (
          <ul className="contents">
            {(all ? lines : lines.slice(0, RECENT_LOOKS)).map((looks) => {
              const id = looks.at(-1)!.id;
              return <LookRow key={id} looks={looks} showsCost={showsCost} open={id === openId} onToggle={() => setOpenId(id === openId ? null : id)} />;
            })}
          </ul>
        )}
        {!all && lines.length > RECENT_LOOKS && <Pressable look="row" data-check-in-action="all-looks" onClick={() => setAll(true)} className={quietRowCls}>{t("routines.runs.all", { count: lines.length })}</Pressable>}
      </Rows>
    </section>
  );
}
