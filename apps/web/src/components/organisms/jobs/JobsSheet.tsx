import { useEffect, useRef, useState } from "react";

import type { KnownJob } from "../../../../../../packages/shared/known-jobs";
import { t } from "@/lib/i18n";
import { useJobSaves, useKnownJobs, type JobRef } from "@/state/server-data/known-jobs";
import type { Bot } from "@/state/store";
import { UntilLoaded } from "@/components/molecules/LoadFailed";
import { PageIntro } from "@/components/molecules/PageHead";
import { NoteRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { SheetPane } from "@/components/molecules/SheetPane";
import { useSubPage } from "@/components/molecules/sub-page";
import { JobList } from "./JobList";
import { JobPage } from "./JobPage";

function JobsPages({ bot, at, back }: { bot: Bot; at: string | undefined; back: () => void }) {
  const shown = useKnownJobs(bot.id);
  const saves = useJobSaves(bot.id);

  const [leaving, setLeaving] = useState<KnownJob>();
  const shownPage = useRef<string>(undefined);
  useEffect(() => {
    shownPage.current = at;
    return () => { shownPage.current = undefined; };
  }, [at]);
  async function remove(job: KnownJob) {
    setLeaving(job);
    const notDeleted = await saves.remove(job.id);
    if (!notDeleted && shownPage.current === job.id) back();
    setLeaving(undefined);
    return notDeleted;
  }

  const { value } = shown;
  const untilLoaded = <UntilLoaded of={shown} failure={t("botPanel.jobs.loadFailed")} lines={2} />;

  if (at) {
    const job = value?.jobs.find(({ id }) => id === at) ?? (leaving?.id === at ? leaving : undefined);
    if (job) return <JobPage key={at} bot={bot} job={job} shown={shown} isLeaving={saves.busy(at)} onDelete={() => remove(job)} />;
    return <Card>{value ? <NoteRow>{t("botPanel.jobs.gone", { name: bot.name })}</NoteRow> : untilLoaded}</Card>;
  }
  return (
    <>
      <PageIntro>{t("botPanel.jobs.intro", { name: bot.name })}</PageIntro>
      {value ? <JobList bot={bot} jobs={value.jobs} shown={shown} /> : <Card label={t("botPanel.jobs.label")}>{untilLoaded}</Card>}
    </>
  );
}

function ListAndPages({ bot }: { bot: Bot }) {
  const { at, back } = useSubPage();
  return <JobsPages bot={bot} at={at} back={back} />;
}

export function JobsSheet({ bot, only, onClose }: { bot: Bot; only?: JobRef; onClose: () => void }) {
  return (
    <SheetPane key={only?.id} data-panel-modal="jobs" title={only?.name ?? t("botPanel.jobs.title")}>
      {only ? <JobsPages bot={bot} at={only.id} back={onClose} /> : <ListAndPages bot={bot} />}
    </SheetPane>
  );
}
