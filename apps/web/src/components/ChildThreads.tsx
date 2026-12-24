import { ChevronDown, CircleAlert, CornerUpLeft, Eye, Loader2 } from "../icons";
import { threadName, threadParent } from "@/lib/child-threads";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { stillRunning, workTree, type WorkNode } from "@/lib/started-work";
import { localizedTaskTitle } from "@/lib/task-title";
import { useEffect } from "react";
import { isEditable } from "@/lib/composer-focus";
import { openThread, useStore, type Bot, type Task } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { COMPOSER_INSTEAD } from "./ComposerInstead";
import { FoldTree, type TreeBranch } from "./FoldTree";
import { useOpenHelper } from "./right-side/use-open-helper";
import { WORK_STATE } from "./strip-rows";

const LIST_NAMES_AT = 8;
const TREE_ROW = "flex min-h-[30px] min-w-0 items-center rounded-[10px] hover:bg-ink/[0.06] has-[:focus-visible]:bg-ink/[0.06] touch:min-h-11";
const TREE_NAME = "flex min-h-[30px] min-w-0 flex-1 items-center gap-2 rounded-[10px] ps-2 pe-1 text-left text-[13px] leading-[18px] outline-none focus-visible:ring-2 focus-visible:ring-focus touch:min-h-11";
const TREE_END = "flex size-7 shrink-0 items-center justify-center";

export interface SwitcherMenu {
  bot: Bot;
  onOpened(): void;
}

function ThreadRow({ node, branch, named, menu }: { node: WorkNode; branch: TreeBranch | undefined; named: boolean; menu?: SwitcherMenu }) {
  const { state, dispatch } = useStore();
  const openHelper = useOpenHelper();
  const title = localizedTaskTitle(node.title);
  const current = menu?.bot.id === node.botId && menu.bot.threadId === node.id;
  const shownState = node.state === "working" || node.state === "needs-you" ? WORK_STATE[node.state] : undefined;
  const mark = shownState && <shownState.Icon size={12} aria-label={shownState.label()} className={cn("shrink-0", shownState.iconClass)} />;
  return (
    <div data-state={node.state} className={cn(TREE_ROW, current && "bg-ink/[0.05]")}>
      <button type="button" data-child-thread={node.id} role={menu ? "menuitem" : undefined} aria-current={current ? "true" : undefined} title={t("chat.openThread", { title })}
        onClick={() => {
          if (!menu) return openHelper({ botId: node.botId, threadId: node.id, name: title });
          openThread(dispatch, { botId: node.botId, threadId: node.id }, state);
          menu.onOpened();
        }}
        className={cn(TREE_NAME, stillRunning(node.state) ? "text-ink" : "text-ink-tertiary", current && "font-medium")}>
        <span dir="auto" className="min-w-0 truncate">{title}</span>
        {named && <span className="max-w-[40%] shrink-0 truncate font-normal text-ink-tertiary">{node.botName}</span>}
        {branch && <span className="shrink-0 font-normal text-ink-tertiary">{branch.count}</span>}
        {branch && mark}
      </button>
      {branch
        ? <button type="button" data-branch-toggle={node.id} aria-label={t("threads.children")} aria-expanded={branch.open} onClick={branch.toggle}
            className={cn(TREE_END, "rounded-full text-ink-tertiary outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus touch:size-11")}>
            <ChevronDown size={12} aria-hidden="true" className={cn(branch.open && "rotate-180")} />
          </button>
        : <span className={TREE_END}>{mark}</span>}
    </div>
  );
}

export function ChildThreads({ parents, level, unnamedBotIds, menu }: { parents: readonly string[]; level: string; unnamedBotIds: readonly string[]; menu?: SwitcherMenu }) {
  const { state } = useStore();
  return (
    <FoldTree roots={workTree(state.bots, parents)} level={level} depth={1} nameInsetPx={LIST_NAMES_AT} label={t("threads.children")}>
      {(node, branch) => <ThreadRow node={node} branch={branch} named={!unnamedBotIds.includes(node.botId)} menu={menu} />}
    </FoldTree>
  );
}

const SUBAGENT_STATE = {
  running: { Icon: Loader2, iconClass: "animate-spin text-success", key: "threads.subagent.running" },
  done: { Icon: Eye, iconClass: "text-ink-secondary", key: "threads.subagent.done" },
  failed: { Icon: CircleAlert, iconClass: "text-warning", key: "threads.subagent.failed" },
} as const;

export function SubagentReadOnly({ subagent }: { subagent: NonNullable<Task["subagent"]> }) {
  const { Icon, iconClass, key } = SUBAGENT_STATE[subagent.status];
  return (
    <div role="status" data-subagent-footer={subagent.status} className={cn(COMPOSER_INSTEAD, "gap-2")}>
      <Icon size={16} aria-hidden="true" className={cn("shrink-0", iconClass)} />
      <p className="min-w-0 text-[13px] text-ink-secondary">{t(key)}</p>
    </div>
  );
}

function ParentThreadLink({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const parent = task && threadParent(task);
  if (!parent) return null;
  const title = threadName(state.bots, parent.threadId);
  const label = title ? t("threads.parent", { title: localizedTaskTitle(title) }) : t("threads.parentUnknown");
  return (
    <button type="button" data-parent-thread={parent.threadId} onClick={() => openThread(dispatch, parent, state)} title={label}
      className="flex min-w-0 shrink items-center gap-1 rounded-full px-2 py-1 text-[12px] text-ink-secondary hover:bg-ink/[0.05] hover:text-ink">
      <CornerUpLeft size={12} aria-hidden="true" className="shrink-0" />
      <span dir="auto" className="min-w-0 truncate">{label}</span>
    </button>
  );
}

function fieldHoldsText(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || !isEditable(target)) return false;
  return Boolean((target as HTMLInputElement).value ?? target.textContent);
}

function useParentThreadShortcut(bot: Bot) {
  const store = useStoreRef();
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const parent = task && threadParent(task);
  const botId = parent?.botId, threadId = parent?.threadId;
  useEffect(() => {
    if (!botId || !threadId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" || !event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      if (fieldHoldsText(event.target)) return;
      event.preventDefault();
      openThread(store.dispatch, { botId, threadId }, store.state());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [botId, threadId, store]);
}

export function ParentThread({ bot, drawLink }: { bot: Bot; drawLink: boolean }) {
  useParentThreadShortcut(bot);
  return drawLink ? <ParentThreadLink bot={bot} /> : null;
}
