import type { KnownJob } from "../../../../../../packages/shared/known-jobs";
import { listOf } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import type { NotDeleted } from "@/state/server-data/known-jobs";
import type { Shown } from "@/state/server-data/use-read";
import type { Bot } from "@/state/store";
import { PageIntro } from "@/components/molecules/PageHead";
import { ItemRow, NavRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";
import { computersOf, dayAndTime, lastUsedAt, placeOf, readinessOf, systemName, timeTaken, type Readiness } from "./job-words";
import { JobSteps } from "./JobSteps";
import { JobBadge } from "./JobBadge";

function stoppedAt({ stoppedLastTime, ways }: KnownJob): string | null {
  if (!stoppedLastTime) return null;
  const { step, system } = stoppedLastTime;
  return ways.length > 1 ? t("botPanel.jobs.routines.stoppedOn", { step, system: systemName(system) }) : t("botPanel.jobs.routines.stopped", { step });
}

function routinesHint(readiness: Readiness, bot: Bot, isStopped: boolean): string {
  switch (readiness.state) {
    case "ready": return t(isStopped ? "botPanel.jobs.routines.readyAfterStop" : "botPanel.jobs.routines.ready");
    case "on-some": return t("botPanel.jobs.routines.onSome", { ready: listOf(readiness.ready), others: listOf(readiness.others) });
    case "done-once": return t("botPanel.jobs.routines.notReady", { name: bot.name });
  }
}

function RoutinesRow({ bot, job }: { bot: Bot; job: KnownJob }) {
  const readiness = readinessOf(job), stopped = stoppedAt(job);
  return (
    <ItemRow title={t("botPanel.ui.botSettingsSimpleRoutines")} hint={[stopped, routinesHint(readiness, bot, stopped !== null)].filter(Boolean).join(" ")}>
      <JobBadge job={job} />
    </ItemRow>
  );
}

function WorkedOnRow({ job }: { job: KnownJob }) {
  return (
    <ItemRow title={t("botPanel.jobs.workedOn")}
      value={(
        <span className="flex flex-col gap-1 text-end whitespace-normal wrap-anywhere">
          {computersOf(job).map(({ id, name, system }) => <span key={id}>{name} ({systemName(system)})</span>)}
        </span>
      )} />
  );
}

const PHONE_HEAD_FITS = 30;
const widthOf = (title: string) => [...title].reduce((width, letter) => width + (/[\u1100-\uffdc]/.test(letter) ? 2 : 1), 0);

export function JobPage({ bot, job, shown, isLeaving, onDelete }: { bot: Bot; job: KnownJob; shown: Shown<unknown>; isLeaving: boolean; onDelete: () => Promise<NotDeleted | undefined> }) {
  const ask = useAskOnBotDevice();
  const now = useRelativeNow();

  async function askToDelete() {
    let isSure = await ask({
      title: t("botPanel.jobs.askDelete", { job: job.title }),
      body: t("botPanel.jobs.askDeleteBody", { name: bot.name }),
      confirmLabel: t("botPanel.jobs.confirmDelete"),
    });
    while (isSure) {
      const notDeleted = await onDelete();
      if (!notDeleted) return;
      isSure = await ask({ title: t("botPanel.jobs.notDeleted"), body: notDeleted.reason, confirmLabel: t("common.tryAgain"), tone: "neutral" });
    }
  }

  return (
    <>
      {phoneApp() && widthOf(job.title) > PHONE_HEAD_FITS && <h3 className="m-0 px-(--group-words-x,14px) text-lead font-medium text-ink wrap-anywhere">{job.title}</h3>}
      <PageIntro>{placeOf(job)}</PageIntro>
      <Card>
        <ItemRow title={t("botPanel.jobs.lastUsed")} value={dayAndTime(lastUsedAt(job), now)} />
        <WorkedOnRow job={job} />
        <ItemRow title={t("botPanel.jobs.takes")} hint={job.lastTookMs !== undefined && t("botPanel.jobs.firstTime", { time: timeTaken(job.firstTookMs) })}
          value={t("botPanel.jobs.about", { time: timeTaken(job.lastTookMs ?? job.firstTookMs) })} />
        <RoutinesRow bot={bot} job={job} />
        <NavRow data-panel-row="delete-job" title={t("botPanel.jobs.delete")} drill={false} danger disabled={isLeaving} onClick={() => void askToDelete()} />
      </Card>
      <JobSteps job={job} shown={shown} />
    </>
  );
}
