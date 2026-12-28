import { Pressable } from "@/components/atoms/Pressable";
import { BellDot, CircleAlert, Clock3, Loader2, type GlyphIcon } from "@/icons";
import type { Bot, Task } from "@/state/store";
import { cn } from "@/lib/cn";
import { busyOnRow } from "@/lib/bot-row";
import { t } from "@/lib/i18n";
import { waitLabel } from "@/lib/started-work";
import { apartThread } from "../../../../../../packages/shared/wire";

export function sidebarBotActivityTasks(bot: Bot, queued: Record<string, unknown[]>, archivedApprovals = false): Array<Task & { queued: boolean }> {
  const tasks = bot.tasks ?? [{
    threadId: bot.threadId, title: t("task.newShort"), createdAt: 0,
    busy: bot.busy, activity: bot.activity, unread: bot.unread,
    waitingForTeammates: bot.waitingForTeammates, waitingOnStarted: bot.waitingOnStarted,
  }];
  return tasks.map((task) => ({ ...task, queued: Boolean(queued[task.threadId]?.length) }))
    .filter((task) => !apartThread(task))
    .filter((task) => task.archivedAt === undefined || (archivedApprovals && task.activity === "waiting-on-you"))
    .filter((task) => task.activity === "waiting-on-you" || task.activity === "working" || task.busy || task.waitingForTeammates === true || task.queued || task.unread);
}

export function sidebarBotStatus(bot: Bot, queued: Record<string, unknown[]>) {
  const tasks = sidebarBotActivityTasks(bot, queued).filter((task) => !task.chatGroup);
  const waiting = bot.activity === "waiting-on-you" || tasks.some((task) => task.activity === "waiting-on-you");
  const working = !waiting && (busyOnRow(bot) || tasks.some((task) => task.busy || task.activity === "working"));
  const teammateWait = !waiting && !working && (Boolean(bot.waitingForTeammates) || tasks.some((task) => Boolean(task.waitingForTeammates)));
  const onTeammate = Boolean(bot.waitingForTeammates && !bot.waitingOnStarted) || tasks.some((task) => task.waitingForTeammates && !task.waitingOnStarted);
  return { waiting, working, teammateWait, teammateWaitLabel: t(onTeammate ? "sidebar.preview.waitingOnTeammate" : "ambient.status.waiting"), queued: tasks.some((task) => task.queued) };
}

export type AttentionThread = { botId: string; botName: string; task: Task & { queued: boolean } };

export function attentionRowStatus(task: AttentionThread["task"]): { Icon: GlyphIcon; colorClass: string; label: string } {
  const waiting = task.activity === "waiting-on-you";
  const teammateWait = !waiting && task.waitingForTeammates === true;
  const working = !waiting && !teammateWait && (task.busy || task.activity === "working");
  const label = waiting ? t("task.waiting") : working ? t("chat.activity.working") : teammateWait ? waitLabel(task, "task.waitingOnTeammate") : task.queued ? t("task.queued") : t("task.unread");
  const Icon = waiting ? CircleAlert : working ? Loader2 : teammateWait || task.queued ? Clock3 : BellDot;
  const colorClass = cn(working && "animate-spin text-success", (waiting || teammateWait) && "text-warning");
  return { Icon, colorClass, label };
}

const attentionRank = (task: AttentionThread["task"]): number => {
  if (task.activity === "waiting-on-you") return 0;
  if (task.waitingForTeammates === true) return 2;
  if (task.busy || task.activity === "working") return 1;
  return task.queued ? 3 : 4;
};

export function crossBotAttentionThreads(bots: Bot[], queued: Record<string, unknown[]>): AttentionThread[] {
  const flat = bots
    .filter((bot) => !bot.hidden)
    .flatMap((bot) => sidebarBotActivityTasks(bot, queued, true)
      .map((task) => ({ ...task, botId: bot.id, botName: bot.name })));
  return flat.toSorted((a, b) => attentionRank(a) - attentionRank(b)).map(({ botId, botName, ...task }): AttentionThread => ({ botId, botName, task }));
}

export function attentionByOwner(entries: readonly AttentionThread[]): AttentionThread[] {
  const seen = new Set<string>();
  return entries.filter((entry) => !seen.has(entry.botId) && Boolean(seen.add(entry.botId)));
}

export function AttentionThreadRows({ entries, onJump, inset = false }: { entries: AttentionThread[]; onJump: (entry: AttentionThread) => void; inset?: boolean }) {
  return <>
    {attentionByOwner(entries).map((entry) => {
      const { Icon, colorClass, label: status } = attentionRowStatus(entry.task);
      const label = `${entry.botName} · ${status}`;
      return <Pressable key={entry.botId} aria-label={label} title={label}
        onClick={() => onJump(entry)}
        className={cn("flex w-full items-center gap-2.5 text-left text-[13px] text-ink hover:bg-menu-hover", inset ? "rounded-md px-2 py-1.5" : "px-3.5 py-2")}>
        <Icon size={inset ? 16 : 15} aria-hidden="true" className={cn("shrink-0", colorClass)} />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{entry.botName}</span>
          <span className="block truncate text-[11px] text-ink-secondary">{status}</span>
        </span>
      </Pressable>;
    })}
  </>;
}
