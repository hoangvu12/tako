import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { closedJobs, jobsIn, jobsOf, OPEN_GROUPS, type Job } from "@/lib/tracked-tasks";
import { useTrackedTasks } from "@/state/server-data/tracked-tasks";
import { useStore } from "@/state/store";
import { ChevronRight } from "@/icons";
import { buttonCls, NoteRow } from "@/components/molecules/rows";
import { MissingDevicesLine } from "@/components/molecules/MissingDevicesLine";
import { Gone } from "@/components/molecules/Gone";
import { useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";
import { JobRow } from "./JobRow";

const GROUP_NAME = { review: "tasks.review", started: "tasks.started", queued: "tasks.queued" } as const;
const HEADING = "m-0 mb-2 px-3 text-[13px] font-medium leading-[18px] text-ink-secondary";

function Rows({ jobs, now, labelledBy }: { jobs: readonly Job[]; now: number; labelledBy: string }) {
  return (
    <ul aria-labelledby={labelledBy} className="m-0 flex list-none flex-col rounded-[14px] border-[0.5px] border-edge bg-composer p-1">
      {jobs.map((job) => <JobRow key={`${job.task.botId} ${job.task.key}`} job={job} now={now} />)}
    </ul>
  );
}

const Count = ({ children }: { children: number }) => <span className="ms-2 font-normal text-ink-tertiary">{children}</span>;

function OpenGroup({ name, jobs, now }: { name: keyof typeof GROUP_NAME; jobs: readonly Job[]; now: number }) {
  const heading = useId();
  if (!jobs.length) return null;
  return (
    <section data-tasks-group={name}>
      <h2 id={heading} className={HEADING}>{t(GROUP_NAME[name])}<Count>{jobs.length}</Count></h2>
      <Rows jobs={jobs} now={now} labelledBy={heading} />
    </section>
  );
}

function ClosedGroup({ jobs, now }: { jobs: readonly Job[]; now: number }) {
  const heading = useId();
  const [open, setOpen] = useState(false);
  if (!jobs.length) return null;
  return (
    <section data-tasks-group="closed">
      <h2 className={HEADING}>
        <button type="button" id={heading} aria-expanded={open} onClick={() => setOpen(!open)}
          className="-mx-1.5 flex h-7 cursor-pointer items-center rounded-md px-1.5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus touch:h-11">
          {t("tasks.closed")}<Count>{jobs.length}</Count>
          <ChevronRight size={12} aria-hidden="true" className={cn("ms-2", open ? "rotate-90" : "rtl:rotate-180")} />
        </button>
      </h2>
      {open && <Rows jobs={jobs} now={now} labelledBy={heading} />}
    </section>
  );
}

export function TasksTab(): ReactNode {
  const { state } = useStore();
  const { value, failed, askAgain } = useTrackedTasks();
  const now = useRelativeNow();
  if (!value) return failed && (
    <div className="m-auto flex flex-col items-center gap-2 px-6">
      <NoteRow tone="danger">{t("tasks.loadFailed")}</NoteRow>
      <button type="button" onClick={() => void askAgain()} className={buttonCls}>{t("chat.retry")}</button>
    </div>
  );
  const { tasks, missing } = value;
  const jobs = jobsOf(state.bots, tasks);
  if (!jobs.length && !missing.length) return <Gone>{t("tasks.empty")}</Gone>;
  return (
    <div data-tasks className="min-w-0 flex-1 overflow-y-auto px-3 pb-8 pt-10">
      <div className="mx-auto flex max-w-[660px] flex-col gap-9">
        {OPEN_GROUPS.map(({ name, states }) => <OpenGroup key={name} name={name} jobs={jobsIn(jobs, states)} now={now} />)}
        <ClosedGroup jobs={closedJobs(jobs)} now={now} />
        <MissingDevicesLine devices={missing} />
      </div>
    </div>
  );
}
