import { useState } from "react";
import { ChevronDown } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { stillRunning, type WorkNode } from "@/lib/started-work";
import { localizedTaskTitle } from "@/lib/task-title";
import { formatElapsed } from "@/lib/working-time";
import { stopBotJob } from "@/state/server-data/bot-work";
import { useStore, type Task } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { FoldTree, type TreeBranch } from "@/components/molecules/FoldTree";
import { useOpenHelper } from "@/components/organisms/right-side/use-open-helper";
import { ICON, ICON_SLOT, LINE, QUIET_BUTTON, ROW, StopButton, STRIP_NAMES_AT, StripRows, TIME, TRAILING_SLOT, useStripMotion, WORK_STATE } from "@/components/organisms/chat/strip-rows";

export type OpenBotJob = NonNullable<Task["botJobs"]>[number];

const JOB_STATE = {
  waiting: WORK_STATE.waiting,
  offline: WORK_STATE.waiting,
  working: WORK_STATE.working,
  "needs-answer": WORK_STATE["needs-you"],
  "needs-ok": WORK_STATE["needs-you"],
} satisfies Record<OpenBotJob["state"], unknown>;

function BotJobRow({ job, botId, now }: { job: OpenBotJob; botId: string; now: number }) {
  const { dispatch } = useStore();
  const [stopping, setStopping] = useState(false);
  const { Icon, iconClass, label } = JOB_STATE[job.state];
  const needsYou = job.state === "needs-answer" || job.state === "needs-ok";
  const stop = () => {
    setStopping(true);
    stopBotJob(botId, job.id).catch((cause) => dispatch({ type: "error", message: friendlyError(cause) })).finally(() => setStopping(false));
  };
  return (
    <div data-bot-job={job.id} data-state={job.state} className={cn(ROW, "hover:bg-ink/[0.04]")}>
      <Pressable title={t("chat.openThread", { title: job.title })} onClick={() => dispatch({ type: "openDm", botId, withBotId: job.peer.botId, at: { jobId: job.id } })} className={cn(LINE, "flex-1 text-ink")}>
        <span className={ICON_SLOT}><Icon size={ICON} aria-label={label()} className={iconClass} /></span>
        <span dir="auto" className="min-w-0 truncate">{job.title}</span>
        <span className="max-w-[40%] shrink-0 truncate text-ink-tertiary">{job.peer.name}</span>
      </Pressable>
      <span className={cn(TIME, needsYou ? "font-medium text-warning" : "text-ink-tertiary")}>{needsYou ? label() : formatElapsed(now - job.startedAt)}</span>
      <StopButton label={t("ambient.stop", { name: job.title })} disabled={stopping} onStop={stop} />
    </div>
  );
}

function AgentRow({ node, branch, ownerBotId, now }: { node: WorkNode; branch: TreeBranch | undefined; ownerBotId: string | undefined; now: number }) {
  const { dispatch } = useStore();
  const openHelper = useOpenHelper();
  const { Icon, iconClass, label } = WORK_STATE[node.state];
  const title = localizedTaskTitle(node.title);
  const running = stillRunning(node.state);
  const said = node.state === "needs-you" || node.state === "failed" ? label() : running ? formatElapsed(now - node.since) : null;
  return (
    <div data-started-row={node.id} data-state={node.state} className={cn(ROW, "hover:bg-ink/[0.04]")}>
      <Pressable title={t("chat.openThread", { title })} onClick={() => openHelper({ botId: node.botId, threadId: node.id, name: title })}
        className={cn(LINE, branch ? "w-auto pe-0" : "flex-1", running ? "text-ink" : "text-ink-tertiary")}>
        <span className={ICON_SLOT}><Icon size={ICON} aria-label={label()} className={iconClass} /></span>
        <span dir="auto" className="min-w-0 truncate">{title}</span>
        {node.botId !== ownerBotId && <span className="max-w-[40%] shrink-0 truncate text-ink-tertiary">{node.botName}</span>}
        {branch && <span className="shrink-0 text-ink-tertiary">{branch.count}</span>}
      </Pressable>
      {branch && (
        <Pressable data-branch-toggle={node.id} aria-label={t("threads.children")} aria-expanded={branch.open} onClick={branch.toggle} className={cn(TRAILING_SLOT, QUIET_BUTTON, "text-ink-tertiary")}>
          <ChevronDown size={12} aria-hidden="true" className={cn(branch.open && "rotate-180")} />
        </Pressable>
      )}
      {branch && <span aria-hidden="true" className="flex-1" />}
      {said && <span className={cn(TIME, node.state === "needs-you" ? "font-medium text-warning" : "text-ink-tertiary")}>{said}</span>}
      {node.kind === "thread" && running
        ? <StopButton label={t("ambient.stop", { name: title })} onStop={() => dispatch({ type: "interrupt", botId: node.botId, threadId: node.id })} />
        : <span aria-hidden="true" className={TRAILING_SLOT} />}
    </div>
  );
}

export function AgentsTab({ threadId, botId, agents, jobs, now }: { threadId: string; botId: string | undefined; agents: readonly WorkNode[]; jobs: readonly OpenBotJob[]; now: number }) {
  const played = useStripMotion();
  return (
    <StripRows>
      {botId && jobs.map((job) => <BotJobRow key={job.id} job={job} botId={botId} now={now} />)}
      <FoldTree roots={agents} level={threadId} nameInsetPx={STRIP_NAMES_AT} label={t("startedWork.title")} played={played}>
        {(node, branch) => <AgentRow node={node} branch={branch} ownerBotId={botId} now={now} />}
      </FoldTree>
    </StripRows>
  );
}
