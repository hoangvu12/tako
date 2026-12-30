import { ChevronDown } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { stillRunning, type WorkNode } from "@/lib/started-work";
import { localizedTaskTitle } from "@/lib/task-title";
import { formatElapsed } from "@/lib/working-time";
import { useStore } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { FoldTree, type TreeBranch } from "@/components/molecules/FoldTree";
import { useOpenHelper } from "@/components/organisms/right-side/use-open-helper";
import { ICON, ICON_SLOT, LINE, QUIET_BUTTON, ROW, StopButton, STRIP_NAMES_AT, StripRows, TIME, TRAILING_SLOT, useStripMotion, WORK_STATE } from "@/components/organisms/chat/strip-rows";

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

export function AgentsTab({ threadId, botId, agents, now }: { threadId: string; botId: string | undefined; agents: readonly WorkNode[]; now: number }) {
  const played = useStripMotion();
  return (
    <StripRows>
      <FoldTree roots={agents} level={threadId} nameInsetPx={STRIP_NAMES_AT} label={t("startedWork.title")} played={played}>
        {(node, branch) => <AgentRow node={node} branch={branch} ownerBotId={botId} now={now} />}
      </FoldTree>
    </StripRows>
  );
}
