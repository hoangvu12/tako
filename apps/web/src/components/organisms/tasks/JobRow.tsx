import { useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import type { Job, JobState } from "@/lib/tracked-tasks";
import { useFinishTask } from "@/state/server-data/tracked-tasks";
import { useStore } from "@/state/store";
import { useTurnLive } from "@/state/turn-status";
import { CheckCircle2, CircleAlert, CircleDashed, Clock3, Loader2, XCircle, type GlyphIcon } from "@/icons";
import { Spinner } from "@/components/atoms/Spinner";
import { Pressable } from "@/components/atoms/Pressable";
import { BotAvatar } from "@/components/atoms/Avatar";
import { threadUpdatedLabel } from "@/components/organisms/sidebar/SidebarThreadRow";
import { useOpenJob } from "./use-open-job";

const MARK: Record<Exclude<JobState, "review">, { Icon: GlyphIcon; className: string; fill?: "currentColor" }> = {
  "needs-ok": { Icon: CircleAlert, className: "text-warning", fill: "currentColor" },
  working: { Icon: Loader2, className: "animate-spin text-success" },
  waiting: { Icon: Clock3, className: "text-ink-secondary" },
  queued: { Icon: CircleDashed, className: "text-ink-tertiary" },
  done: { Icon: CheckCircle2, className: "text-ink-tertiary" },
  canceled: { Icon: XCircle, className: "text-ink-tertiary" },
};
const MARK_SLOT = "flex h-full w-11 shrink-0 items-center justify-center rounded-[10px]";

function leadOf({ state, task }: Job): string | undefined {
  switch (state) {
    case "needs-ok": return t("tasks.needsOk");
    case "working": return t("chat.activity.working");
    case "waiting": return t("tasks.waiting");
    case "queued": return task.workerThreadId ? undefined : t("tasks.notStarted");
    case "canceled": return t("tasks.canceled");
    case "review": case "done": return undefined;
  }
}

function FinishMark({ job }: { job: Job }) {
  const { dispatch } = useStore();
  const finishTask = useFinishTask();
  const [busy, setBusy] = useState(false);
  const finish = () => {
    setBusy(true);
    finishTask(job.task).catch((error: unknown) => dispatch({ type: "error", message: friendlyError(error) })).finally(() => setBusy(false));
  };
  return (
    <Pressable data-finish-task busy={busy} onClick={finish} aria-label={t("tasks.finish", { title: job.task.title })} title={t("tasks.finish", { title: job.task.title })}
      className={cn(MARK_SLOT, "text-ink-secondary hover:text-ink")}>
      {busy ? <Spinner size="icon" /> : (
        <>
          <span aria-hidden="true" className="size-2.5 rounded-full bg-accent group-hover/job:hidden job-focus-seen:hidden touch:hidden" />
          <CheckCircle2 size={18} aria-hidden="true" className="hidden group-hover/job:block job-focus-seen:block touch:block" />
        </>
      )}
    </Pressable>
  );
}

function Mark({ state }: { state: Exclude<JobState, "review"> }) {
  const { Icon, className, fill } = MARK[state];
  return <span className={MARK_SLOT}><Icon size={16} fill={fill} aria-hidden="true" className={className} /></span>;
}

export function JobRow({ job, now }: { job: Job; now: number }) {
  const { bot, task, threadId, state } = job;
  const openJob = useOpenJob();
  const { label } = useTurnLive(task.status === "started" ? threadId : null);
  const lead = leadOf(job);
  const detail = label?.trim() || task.firstLine || (lead ? "" : threadUpdatedLabel(task.updatedAt, now));
  return (
    <li data-job={state} className="group/job flex h-[60px] items-center rounded-[10px] hover:bg-ink/[0.05]">
      {state === "review" ? <FinishMark job={job} /> : <Mark state={state} />}
      <Pressable onClick={() => openJob(job)} className="-ms-3 flex h-full min-w-0 flex-1 items-center gap-3 rounded-[10px] px-3 text-start">
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block truncate text-[14px] font-medium leading-5 text-ink">{task.title}</span>
          <span dir="auto" className="block truncate text-[13px] leading-[18px] text-ink-secondary">
            {lead && <span className={cn(state === "needs-ok" && "text-warning")}>{lead}</span>}
            {lead && detail && " · "}
            {detail}
          </span>
        </span>
        <span className="flex max-w-[35%] shrink-0 items-center gap-2 text-[13px] leading-[18px] text-ink-secondary">
          <BotAvatar bot={bot} state="idle" size={20} animated={false} />
          <span dir="auto" className="min-w-0 truncate">{bot.name}</span>
        </span>
      </Pressable>
    </li>
  );
}
