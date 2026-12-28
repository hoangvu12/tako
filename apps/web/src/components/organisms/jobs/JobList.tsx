import type { KnownJob } from "../../../../../../packages/shared/known-jobs";
import { cn } from "@/lib/cn";
import { useKeptOrder } from "@/lib/kept-rows";
import { t } from "@/lib/i18n";
import { usePhoneLayout } from "@/lib/use-media-query";
import type { Shown } from "@/state/server-data/use-read";
import type { Bot } from "@/state/store";
import { ServiceTile } from "@/components/atoms/icons/ServiceIcon";
import { NotRefreshed } from "@/components/molecules/LoadFailed";
import { NavRow, NoteRow } from "@/components/molecules/Row";
import { Card, groupHeadCls } from "@/components/molecules/RowGroup";
import { useSubPage } from "@/components/molecules/sub-page";
import { useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";
import { JobBadge } from "./JobBadge";
import { dayOf, jobCount, lastUsedAt, placeOf, usedOn } from "./job-words";

const TILE_COLORS = ["#7c5cff", "#0f9d8a", "#d9482b", "#2f6fed"] as const;

function tileColor(name: string): string {
  let hash = 0;
  for (const letter of name) hash = (hash * 46 + letter.codePointAt(0)!) % 10_007;
  return TILE_COLORS[hash % TILE_COLORS.length]!;
}

function JobRow({ job, now, isNarrow }: { job: KnownJob; now: number; isNarrow: boolean }) {
  const { open } = useSubPage();
  const place = placeOf(job), at = lastUsedAt(job);
  const badge = <JobBadge job={job} />;
  return (
    <NavRow
      data-panel-row={`job:${job.id}`}
      title={job.title}
      hint={isNarrow ? <><span className="block truncate">{place}</span><span className="mt-1 flex items-center gap-2">{badge}{usedOn(at, now)}</span></> : place}
      leading={<ServiceTile size={24} card={{ label: job.where, color: tileColor(job.where) }} />}
      value={!isNarrow && <span className="flex items-center gap-4 text-start"><span className="flex w-31">{badge}</span><span className="w-18 tabular-nums">{dayOf(at, now)}</span></span>}
      onClick={() => open(job.id, job.title)}
    />
  );
}

export function JobList({ bot, jobs, shown }: { bot: Bot; jobs: readonly KnownJob[]; shown: Shown<unknown> }) {
  const now = useRelativeNow();
  const isNarrow = usePhoneLayout();
  const newestFirst = jobs.toSorted((a, b) => lastUsedAt(b) - lastUsedAt(a));
  const rows = useKeptOrder(newestFirst, (job) => job.id);
  if (!rows.length) {
    return <Card label={t("botPanel.jobs.label")} action={<NotRefreshed of={shown} />}><NoteRow>{t("botPanel.jobs.empty", { name: bot.name })}</NoteRow></Card>;
  }
  return (
    <Card
      label={jobCount(rows.length)}
      action={<span className="flex items-center gap-4"><NotRefreshed of={shown} />{!isNarrow && <span className={cn(groupHeadCls, "w-25")}>{t("botPanel.jobs.lastUsed")}</span>}</span>}
      footnote={t("botPanel.jobs.footnote", { name: bot.name })}
    >
      {rows.map((job) => <JobRow key={job.id} job={job} now={now} isNarrow={isNarrow} />)}
    </Card>
  );
}
