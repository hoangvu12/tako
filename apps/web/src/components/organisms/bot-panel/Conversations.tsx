import { useMemo, useState, type ComponentProps } from "react";
import { ChevronDown, ChevronUp, Search, SquarePen } from "@/icons";

import { cn } from "@/lib/cn";
import { llmThreadTitlesEnabled } from "@/lib/feature-flags";
import { activeLocale, t } from "@/lib/i18n";
import { usePhoneLayout } from "@/lib/use-media-query";
import { useLastLine } from "@/state/server-data/last-line";
import { currentTaskBot, openBotThread, useStore, visibleMessages, type Bot, type Task } from "@/state/store";
import { lastLine } from "@/components/organisms/sidebar/sidebar-preview";
import { isArchived, orderedThreadList, SidebarThreadRow, stampClock, threadRecency, threadRowActions, useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";
import { filterTasks } from "./TaskPicker";
import { SearchField } from "@/components/molecules/SearchField";
import { apartThread } from "../../../../../../packages/shared/wire"; import { ChildThreads } from "@/components/organisms/chat/ChildThreads"; import { BotDmsCard } from "./BotDms"; import { hasChildThreads } from "@/lib/child-threads";

export const CONVERSATIONS_SHOWN = 3;
const PANEL_ROW_LOOK = "[&_.font-semibold]:font-medium [&_time]:text-[12px] [&_time]:text-ink-tertiary [&_span.bg-accent]:size-2";

const ROOM_FOR_THE_LINE = "\u00a0";

type PanelThread = Pick<Task, "threadId" | "title" | "createdAt"> & Partial<Task>;
type RowProps = Omit<ComponentProps<typeof SidebarThreadRow>, "panel" | "preview" | "task" | "ownerId" | "current" | "folders" | "now" | "locale">;

function ConversationRow({ bot, task, now, onlyIfLineSays, ...actions }: { bot: Bot; task: PanelThread; now: number; onlyIfLineSays?: string } & RowProps) {
  const { instances } = useStore().state;
  const isOpen = task.threadId === bot.threadId;
  const lineElsewhere = useLastLine(bot, isOpen ? null : task.threadId, instances);
  const preview = isOpen ? lastLine(currentTaskBot(bot), visibleMessages(bot), instances) : lineElsewhere ?? ROOM_FOR_THE_LINE;
  if (onlyIfLineSays && !preview.toLowerCase().includes(onlyIfLineSays.toLowerCase())) return null;
  return (
    <div role="listitem" data-conversation={task.threadId}>
      <SidebarThreadRow panel preview={preview} task={task} ownerId={bot.id} current={isOpen}
        folders={bot.projects} now={stampClock(threadRecency(task), now)} locale={activeLocale()} {...actions} />
      <ChildThreads parents={[task.threadId]} level={task.threadId} unnamedBotIds={[bot.id]} />
    </div>
  );
}

export function BotConversations({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const now = useRelativeNow();
  const phone = usePhoneLayout();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const generatedTitles = llmThreadTitlesEnabled(state.config);
  const actions = useMemo(() => {
    const { onRename, onRegenerateTitle, onDelete, onMove, onPin, onArchive } = threadRowActions(bot.id, dispatch, generatedTitles);
    return { onRename, onRegenerateTitle, onDelete, onMove, onPin, onArchive };
  }, [bot.id, dispatch, generatedTitles]);

  const threads = (bot.tasks ?? [{ threadId: bot.threadId, title: t("botPanel.ui.taskNewShort"), createdAt: 0 }])
    .filter((task) => !apartThread(task))
    .map((task) => {
      const thread = currentTaskBot(bot, task.threadId);
      return {
        ...task, busy: thread.busy, activity: thread.activity, waitingForTeammates: thread.waitingForTeammates,
        turnStartedAt: thread.turnStartedAt ?? undefined, queued: Boolean(state.pendingQueued[task.threadId]?.length),
      };
    });
  const conversations = orderedThreadList(threads.filter((task) => !isArchived(task) || task.threadId === bot.threadId));
  const archived = orderedThreadList(threads.filter((task) => isArchived(task) && task.threadId !== bot.threadId));
  const needle = query.trim();
  const collapsed = conversations.filter((task, index) => index < CONVERSATIONS_SHOWN || task.threadId === bot.threadId);
  const byTitle = filterTasks(conversations, needle);
  const byLastLineOnly = needle ? conversations.filter((task) => !byTitle.includes(task)) : [];
  const shown = needle ? byTitle : expanded ? conversations : collapsed;
  const hidden = conversations.length - collapsed.length;
  const project = bot.projects?.find((folder) => folder.id === bot.tasks?.find((task) => task.threadId === bot.threadId)?.projectId);

  const closeOnPhone = () => {
    if (phone) dispatch({ type: "toggleSettings", open: false });
  };
  const select = (task: { threadId: string }) => {
    if (task.threadId !== bot.threadId) openBotThread(dispatch, bot, task.threadId);
    closeOnPhone();
  };
  const startNew = () => {
    dispatch({ type: "newTask", botId: bot.id, ...(project ? { projectId: project.id } : {}) });
    closeOnPhone();
  };
  const stopSearching = () => {
    setQuery("");
    setSearching(false);
  };

  // An open search stays up even if archiving leaves one conversation, so it can still be cleared.
  // An archived open conversation stays listed too, so it is not hidden while it is open.
  const listed = conversations.length >= 2 || searching || hasChildThreads(state.bots, conversations.map((task) => task.threadId)) || conversations.some((task) => task.threadId === bot.threadId && isArchived(task));
  const row = (task: (typeof threads)[number], onlyIfLineSays?: string) => <ConversationRow key={task.threadId} bot={bot} task={task} now={now} onlyIfLineSays={onlyIfLineSays} onSelect={select} {...actions} />;

  return (
    <section data-panel-card="conversations" aria-label={t("botPanel.conversations.title")} className="mt-3.5">
      <div className={cn("flex items-center gap-2", listed && "mb-2")}>
        <button
          type="button"
          data-conversations-new
          aria-label={t("botPanel.conversations.new")}
          onClick={startNew}
          className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-ink/[0.05] px-3.5 text-[14px] font-medium text-ink transition-colors hover:bg-ink/[0.09]"
        >
          <SquarePen size={15} aria-hidden="true" className="shrink-0 text-ink-secondary" />
          <span className="truncate">{t("botPanel.conversations.new")}</span>
        </button>
        {listed && (
          <button
            type="button"
            data-conversations-search
            aria-label={t("botPanel.conversations.search")}
            title={t("botPanel.conversations.search")}
            aria-pressed={searching}
            onClick={() => (searching ? stopSearching() : setSearching(true))}
            className={cn("flex size-9 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink", searching && "bg-ink/[0.06] text-ink")}
          >
            <Search size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      {listed && searching && (
        <SearchField
          autoFocus
          data-conversations-query
          value={query}
          onChange={setQuery}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            stopSearching();
          }}
          label={t("botPanel.conversations.searchPlaceholder", { name: bot.name })}
          className="mb-1.5"
        />
      )}
      {listed && <div role="list" aria-label={t("botPanel.conversations.title")} className={cn("peer flex flex-col gap-px", PANEL_ROW_LOOK)}>
        {shown.map((task) => row(task))}
        {byLastLineOnly.map((task) => row(task, needle))}
      </div>}
      {listed && needle && byTitle.length === 0 && (
        <p className="hidden peer-empty:block px-3 py-3 text-[13px] text-ink-secondary">{t("botPanel.ui.taskNoMatch", { query: needle })}</p>
      )}
      {listed && !needle && hidden > 0 && (
        <button
          type="button"
          data-conversations-more
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
          className="mt-0.5 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] text-ink-secondary hover:bg-ink/[0.04] hover:text-ink"
        >
          {expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          {expanded ? t("botPanel.conversations.showFewer") : t("botPanel.conversations.showMore", { count: hidden })}
        </button>
      )}
      {!needle && archived.length > 0 && (
        <button
          type="button"
          data-conversations-archived
          aria-expanded={showArchived}
          onClick={() => setShowArchived((open) => !open)}
          className="mt-0.5 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] text-ink-secondary hover:bg-ink/[0.04] hover:text-ink"
        >
          {showArchived ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          {t("botPanel.ui.taskArchivedList", { count: archived.length })}
        </button>
      )}
      {!needle && showArchived && archived.length > 0 && (
        <div role="list" aria-label={t("botPanel.ui.taskArchivedList", { count: archived.length })} className={cn("flex flex-col gap-px", PANEL_ROW_LOOK)}>
          {archived.map((task) => row(task))}
        </div>
      )}
      <BotDmsCard bot={bot} />
    </section>
  );
}
