import { memo, useEffect, useRef, useState, type Dispatch } from "react";
import { Archive, ArchiveRestore, Clock3, FolderInput, Link2, Link2Off, Loader2, MoreHorizontal, Pencil, Pin, PinOff, RefreshCw, Trash2 } from "@/icons";
import type { Action, BotProject, Task } from "@/state/store";
import { cn } from "@/lib/cn";
import { BareField } from "@/components/atoms/BareField";
import { Pressable } from "@/components/atoms/Pressable";
import { Spinner } from "@/components/atoms/Spinner";
import { Menu, MenuContextTrigger, menuGroups, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import type { LocaleKey } from "@/locales";
import { t } from "@/lib/i18n";
import { waitLabel } from "@/lib/started-work";
import { nextRename, selectName } from "@/lib/rename";
import { threadRefUrl } from "@/lib/thread-refs";
import { copyText } from "@/lib/copy-text";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { threadLinkLabel } from "../../../../../../packages/shared/thread-link";
import { isSnoozed, orderedThreadList } from "../../../../../../packages/shared/wire";
import { WorkingTimer } from "@/components/atoms/tako/WorkingIndicator";
import { localizedTaskTitle } from "@/lib/task-title";
import { sameFields } from "./same";

export { isSnoozed, orderedThreadList };

type ThreadRowTask = Pick<Task, "threadId" | "title" | "projectId" | "busy" | "activity" | "unread" | "openedBy" | "closedBy" | "archivedAt" | "snoozedUntil" | "waitingForTeammates" | "waitingOnStarted" | "link" | "turnStartedAt"> & {
  queued?: boolean;
  pinned?: boolean;
  createdAt?: number;
  updatedAt?: number;
  lastThreadOrderAt?: number;
};

export function formatUpdatedAt(at: number): string {
  if (!Number.isFinite(at) || at <= 0) return "";
  return new Date(at).toLocaleString([], { dateStyle: "short", timeStyle: "short" });
}

export function threadUpdatedLabel(at: number, now: number): string {
  if (stampClock(at, now) === undefined) return formatUpdatedAt(at);
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return t("task.updated.justNow");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t("task.updated.minutes", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (seconds < 86_400) return t("task.updated.hours", { count: hours });
  const days = Math.round(hours / 24);
  if (days === 1) return t("task.updated.yesterday");
  return t("task.updated.days", { count: days });
}

export function stampClock(at: number, now: number): number | undefined {
  if (!Number.isFinite(at) || at <= 0 || !Number.isFinite(now)) return undefined;
  return Math.max(0, Math.round((now - at) / 1000)) < 7 * 86_400 ? now : undefined;
}

export function threadRecency(task: { updatedAt?: number; createdAt?: number }): number {
  if (typeof task.updatedAt === "number" && Number.isFinite(task.updatedAt)) return task.updatedAt;
  if (typeof task.createdAt === "number" && Number.isFinite(task.createdAt)) return task.createdAt;
  return 0;
}

export function threadOpenerLabel(task: Pick<Task, "openedBy">): string | null {
  const name = task.openedBy?.name.trim();
  return name ? t("task.openedBy", { name }) : null;
}

export function threadByline(task: Pick<Task, "openedBy" | "closedBy" | "archivedAt" | "snoozedUntil">): string | null {
  const closer = task.closedBy?.name.trim();
  if (closer) return t("task.closedBy", { name: closer });
  if (isArchived(task)) return t("task.archived");
  return isSnoozed(task) ? t("task.snoozed") : threadOpenerLabel(task);
}

export const isArchived = (task: Pick<Task, "archivedAt">): boolean => task.archivedAt !== undefined;

const nextSixPm = () => {
  const when = new Date();
  when.setHours(18, 0, 0, 0);
  if (when.getTime() <= Date.now()) when.setDate(when.getDate() + 1);
  return when.getTime();
};

const tomorrowNineAm = () => {
  const when = new Date();
  when.setDate(when.getDate() + 1);
  when.setHours(9, 0, 0, 0);
  return when.getTime();
};

const isWorking = (task: Pick<Task, "activity" | "busy">): boolean => task.activity === "working" || Boolean(task.busy);

const isWaitingOnTeammate = (task: Pick<Task, "waitingForTeammates">): boolean =>
  task.waitingForTeammates === true;

export function useRelativeNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const sync = () => { if (document.visibilityState === "visible") setNow(Date.now()); };
    const timer = window.setInterval(sync, 30_000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return now;
}
const attentionRank = (task: ThreadRowTask, activeId: string): number => {
  if (task.activity === "waiting-on-you") return 0;
  if (isWaitingOnTeammate(task)) return 2;
  if (task.busy || task.activity === "working") return 1;
  if (task.queued) return 3;
  if (task.unread) return 4;
  if (task.threadId === activeId) return 5;
  return 6;
};

export function orderedSidebarThreads<T extends ThreadRowTask>(tasks: T[], activeId: string): T[] {
  return tasks
    .map((task, index) => ({ task, index, rank: attentionRank(task, activeId) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.task);
}

export function threadRowActions(botId: string, dispatch: Dispatch<Action>, generatedTitles: boolean) {
  return {
    onRename: (task: { threadId: string }, title: string) => dispatch({ type: "renameTask", botId, threadId: task.threadId, title }),
    onRegenerateTitle: generatedTitles ? (task: { threadId: string }, onSettled: (ok: boolean) => void) => dispatch({ type: "regenerateTaskTitle", botId, threadId: task.threadId, onSettled }) : undefined,
    onDelete: (task: { threadId: string }) => dispatch({ type: "deleteTask", botId, threadId: task.threadId }),
    onMove: (task: { threadId: string }, projectId: string | null) => dispatch({ type: "updateTask", botId, threadId: task.threadId, patch: { projectId } }),
    onArchive: (task: { threadId: string }, archivedAt: number | null) => dispatch({ type: "updateTask", botId, threadId: task.threadId, patch: { archivedAt } }),
    onPin: (task: { threadId: string }, pinned: boolean) => dispatch({ type: "updateTask", botId, threadId: task.threadId, patch: { pinned } }),
    onSnooze: (task: { threadId: string }, snoozedUntil: number | null) => dispatch({ type: "updateTask", botId, threadId: task.threadId, patch: { snoozedUntil } }),
    onLink: (task: { threadId: string }, link: string | null) => dispatch({ type: "updateTask", botId, threadId: task.threadId, patch: { link } }),
  };
}

type ThreadRowProps = {
  task: ThreadRowTask;
  ownerId: string;
  current: boolean;
  folders?: BotProject[];
  activityLabel?: string;
  now?: number;
  locale: string;
  onSelect: (task: ThreadRowTask) => void;
  onRename: (task: ThreadRowTask, title: string) => void;
  onRegenerateTitle?: (task: ThreadRowTask, onSettled: (ok: boolean) => void) => void;
  onDelete: (task: ThreadRowTask) => void;
  onMove?: (task: ThreadRowTask, folderId: string | null) => void;
  onArchive?: (task: ThreadRowTask, archivedAt: number | null) => void;
  onPin?: (task: ThreadRowTask, pinned: boolean) => void;
  onSnooze?: (task: ThreadRowTask, snoozedUntil: number | null) => void;
  onLink?: (task: ThreadRowTask, link: string | null) => void;
  panel?: boolean;
  preview?: string;
};

const sameThreadRow = ({ task: previousTask, ...previous }: ThreadRowProps, { task, ...next }: ThreadRowProps): boolean =>
  sameFields(previousTask, task) && sameFields(previous, next);

export const SidebarThreadRow = memo(function SidebarThreadRow({ task, ownerId, current, folders, onSelect, onRename, onRegenerateTitle, onDelete, onMove, onArchive, onPin, onSnooze, onLink, activityLabel, now, panel = false, preview }: ThreadRowProps) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const [deleting, setDeleting] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const displayTitle = localizedTaskTitle(task.title);
  const finishing = useRef(false);
  const actionRef = useRef<HTMLButtonElement>(null);
  const status = task.activity === "waiting-on-you" ? t("task.waiting") : isWaitingOnTeammate(task) ? waitLabel(task, "task.waitingOnTeammate") : isWorking(task) ? activityLabel ?? t("chat.activity.working") : task.queued ? t("task.queued") : null;
  const byline = threadByline(task);
  const updatedAt = threadRecency(task);
  const updatedStamp = formatUpdatedAt(updatedAt);
  const updatedLabel = now === undefined ? updatedStamp : threadUpdatedLabel(updatedAt, now);
  const closed = Boolean(task.closedBy) && !status;
  const archived = isArchived(task);
  const snoozed = isSnoozed(task);
  const startRename = () => { finishing.current = false; setDraft(task.title); setRenaming(true); };
  const copyLink = () => {
    void copyText(threadRefUrl({ botId: ownerId, threadId: task.threadId }));
  };
  const regenerateTitle = () => new Promise<void>((resolve, reject) => {
    setRegenerating(true);
    onRegenerateTitle?.(task, (ok) => { setRegenerating(false); if (ok) resolve(); else reject(new Error("title")); });
  });
  const finishRename = (save: boolean) => {
    if (finishing.current) return;
    finishing.current = true;
    const title = save ? nextRename(task.title, draft) : null;
    setRenaming(false);
    if (title) onRename(task, title);
  };
  const folder = folders?.find((one) => one.id === task.projectId);
  const busy = isWorking(task);
  const snoozeFor = (key: string, label: LocaleKey, at: number | (() => number)): MenuRow => ({ key, label: t(label), disabled: busy, onSelect: () => onSnooze?.(task, typeof at === "number" ? at : at()) });
  const rows = menuGroups([
    [
      { key: "link", label: t("task.copyLink"), icon: <Link2 size={16} />, onSelect: copyLink },
      { key: "rename", label: t("task.renameAria"), icon: <Pencil size={16} />, onSelect: startRename },
      onRegenerateTitle && { key: "title", label: t(regenerating ? "task.regeneratingTitle" : "task.regenerateTitle"), icon: regenerating ? <Spinner size="icon" /> : <RefreshCw size={16} />, disabled: regenerating, onSelect: regenerateTitle },
      onMove && folders?.length ? { key: "folder", label: t("folder.move"), icon: <FolderInput size={16} />, submenu: [
        { key: "none", label: t("folder.none"), checked: !folder, onSelect: () => onMove(task, null) },
        ...folders.map((one) => ({ key: one.id, label: `${one.emoji ? `${one.emoji} ` : ""}${one.name}`, checked: one === folder, onSelect: () => onMove(task, one.id) })),
      ] } : null,
      onPin && { key: "pin", label: t(task.pinned === true ? "sidebar.bot.unpin" : "sidebar.bot.pin"), icon: task.pinned === true ? <PinOff size={16} /> : <Pin size={16} />, onSelect: () => onPin(task, task.pinned !== true) },
      onLink && task.link ? { key: "remove-link", label: t("task.removeLink"), icon: <Link2Off size={16} />, onSelect: () => onLink(task, null) } : null,
      onArchive && { key: "archive", label: t(archived ? "task.unarchive" : "task.archive"), icon: archived ? <ArchiveRestore size={16} /> : <Archive size={16} />, disabled: busy, onSelect: () => onArchive(task, archived ? null : Date.now()) },
    ],
    onSnooze ? [
      { ...snoozeFor("snooze", "task.snoozeUntilActivity", 0), heading: t("task.snooze") },
      snoozeFor("tonight", "task.snoozeTonight", nextSixPm),
      snoozeFor("tomorrow", "task.snoozeTomorrow", tomorrowNineAm),
      snoozed ? { key: "stop-snoozing", label: t("task.stopSnoozing"), onSelect: () => onSnooze(task, null) } : null,
    ] : [],
    [{ key: "delete", label: t("task.deleteAria"), icon: <Trash2 size={16} />, danger: true, disabled: busy, onSelect: () => setDeleting(true) }],
  ]);
  const heading = <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
    <span dir="auto" className={cn("min-w-0 flex-1 max-w-max truncate", task.unread && "font-semibold text-ink", (closed || archived || snoozed) && !current && "text-ink-tertiary")}>{displayTitle}</span>
    {byline && (
      <span className="min-w-0 max-w-[45%] shrink truncate font-normal text-ink-tertiary">{byline}</span>
    )}
  </span>;
  return <>
    <Menu label={t("task.actions", { title: displayTitle })} rows={rows} align="start">
    <div className={cn("group/thread relative flex min-w-0 items-center rounded-md", current ? "bg-raised" : "hover:bg-raised/50", panel && cn("items-start rounded-field", current ? "bg-ink/[0.07]" : "hover:bg-ink/[0.04]"))}>
      {renaming ? <BareField autoFocus value={draft} maxLength={80} aria-label={t("task.renameAria")}
        onFocus={(event) => selectName(event.currentTarget)} onValueChange={setDraft} onBlur={() => finishRename(true)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); finishRename(true); } else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finishRename(false); } }}
        dir="auto" className="m-1 flex-1 rounded border border-accent/50 bg-inset px-2 py-1 text-[13px] touch:text-[13px]" /> : <MenuContextTrigger
        render={<Pressable />} data-sidebar-thread-row={task.threadId} aria-current={current ? "page" : undefined}
        title={[displayTitle, updatedStamp, status, closed ? t("task.closed") : null, archived ? t("task.archived") : null, snoozed ? t("task.snoozed") : null, task.unread ? t("task.unread") : null].filter(Boolean).join(" · ")}
        onClick={() => onSelect(task)} onDoubleClick={startRename}
        className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-md pl-6 pr-1 text-left text-[13px] font-medium", "min-h-8 py-1.5", current ? "font-semibold text-ink" : "text-ink-secondary hover:text-ink", panel && "rounded-field py-2 pl-3 text-[14px]")}>
        {panel ? <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          {heading}
          {preview && <span dir="auto" className="truncate text-[13px] font-normal text-ink-secondary">{preview}</span>}
          {isWorking(task) && <span data-thread-working="" className="flex items-center gap-1 text-[12px] font-normal text-success">
            {t("chat.activity.working")}{task.turnStartedAt ? <><span aria-hidden="true">·</span><WorkingTimer since={task.turnStartedAt} /></> : null}
          </span>}
        </span> : heading}
      </MenuContextTrigger>}
      {task.link && <a href={task.link} target="_blank" rel="noreferrer" dir="ltr" title={task.link} aria-label={t("task.openLink", { link: threadLinkLabel(task.link) ?? task.link })}
        className="shrink-0 rounded px-1 font-mono text-[11px] text-ink-secondary hover:bg-raised hover:text-ink not-forced-colors:outline-none [unicode-bidi:isolate]">{threadLinkLabel(task.link) ?? t("task.link")}</a>}
      {!renaming && <MenuContextTrigger render={<span />} className={cn("flex shrink-0 items-center gap-2 px-1", panel && "pt-2.5")} onClick={() => onSelect(task)}>
        {updatedLabel && <time dateTime={new Date(updatedAt).toISOString()} className="shrink-0 tabular-nums text-[10px] text-ink-secondary">{updatedLabel}</time>}
        {task.pinned === true && <Pin size={11} className="shrink-0 text-ink-secondary" aria-label={t("sidebar.bot.pin")} />}
        {task.activity === "waiting-on-you" ? <span className="shrink-0 text-[10px] font-medium text-warning">{t("task.waiting")}</span> : isWaitingOnTeammate(task) ? <Clock3 size={11} className="shrink-0 text-ink-secondary" aria-label={waitLabel(task, "task.waitingOnTeammate")} /> : isWorking(task) && !panel ? <Loader2 size={11} className="shrink-0 animate-spin text-success" aria-label={activityLabel ?? t("chat.activity.working")} /> : task.queued ? <span className="shrink-0 text-[10px] text-ink-secondary">{t("task.queued")}</span> : null}
        {task.unread && <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-label={t("task.unread")} />}
      </MenuContextTrigger>}
      <MenuTrigger ref={actionRef} aria-label={t("task.actions", { title: displayTitle })}
        className={cn("mr-0.5 flex size-6 shrink-0 items-center justify-center rounded text-ink-secondary opacity-0 hover:bg-raised hover:text-ink focus-visible:opacity-100 aria-expanded:opacity-100 group-hover/thread:opacity-100 max-md:opacity-70 touch:opacity-70", panel && "mt-1.5")}>
        <MoreHorizontal size={13} />
      </MenuTrigger>
    </div>
    </Menu>
    <ConfirmDialog open={deleting} title={t("task.deleteConfirm")} body={t("confirm.threadDelete", { title: task.title })} confirmLabel={t("task.deleteAria")}
      onCancel={() => setDeleting(false)} onConfirm={() => { if (!isWorking(task)) onDelete(task); setDeleting(false); }} />
  </>;
}, sameThreadRow);
