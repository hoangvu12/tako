import { useState } from "react";

import { hasChildThreads } from "@/lib/child-threads"; import { botConversations, CONVERSATION_SEARCH_FROM, filterConversations, setMainConversation } from "@/lib/bot-conversations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { groupByProject } from "@/lib/project-groups";
import { usePhoneLayout } from "@/lib/use-media-query";
import { useStore, type Bot } from "@/state/store";
import { useProjects } from "@/state/server-data/projects";
import { openBotThread } from "@/state/thread-navigation";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { confirmConversationDelete, ConversationRows } from "@/components/organisms/chat/ConversationRows";
import { SearchField } from "@/components/molecules/SearchField";
import { Card, LabelAction } from "@/components/molecules/RowGroup";
import { smallRowsCls } from "@/components/molecules/Row";

const SHOWN = 5;
const EVEN_ROOM_AROUND = "py-[calc(var(--row-x,8px)-8px)]";

export function ConversationsCard({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const askConfirm = useAskOnBotDevice();
  const phone = usePhoneLayout();
  const readOnly = bot.deviceOffline;
  const conversations = botConversations(bot);
  const onOpen = (threadId: string) => {
    if (threadId !== bot.threadId) openBotThread(dispatch, bot, threadId);
    if (phone) dispatch({ type: "toggleSettings", open: false });
  };
  const projects = useProjects().value?.projects ?? [];
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  if (conversations.length < 2 && !hasChildThreads(state.bots, conversations.map((entry) => entry.threadId))) return null;
  const searchable = conversations.length >= CONVERSATION_SEARCH_FROM;
  const needle = searchable ? query.trim() : "";
  const grouped = needle ? undefined : groupByProject(state.bots, bot, conversations, projects), withoutProject = grouped?.withoutProject ?? conversations;
  const hidden = needle ? 0 : Math.max(0, withoutProject.length - SHOWN);
  const shown = expanded || !hidden ? withoutProject : withoutProject.filter((entry, index) => index < SHOWN || entry.current);
  const found = needle ? filterConversations(conversations, needle) : [];
  const more = withoutProject.length - shown.length;
  return (
    <Card
      label={t("botPanel.conversations.title")}
      anchor="conversations-list"
      action={hidden > 0 ? (
        <LabelAction data-panel-action="conversations-more" onClick={() => setExpanded((value) => !value)}>
          {expanded ? t("botPanel.conversations.showFewer") : t("botPanel.conversations.showMore", { count: more || hidden })}
        </LabelAction>
      ) : undefined}
    >
      {searchable && (
        <div className="px-[var(--row-x,8px)] py-[var(--row-y,6px)]">
          <SearchField
            data-conversations-query=""
            value={query}
            onChange={setQuery}
            onKeyDown={(event) => {
              if (event.key === "Enter" && needle && found.length === 1) { event.preventDefault(); onOpen(found[0]!.threadId); }
            }}
            label={t("botPanel.conversations.searchPlaceholder", { name: bot.name })}
            placeholder={t("botPanel.conversations.search")}
          />
        </div>
      )}
      {needle && found.length === 0 && <p className="px-2 py-2 text-label text-ink-secondary">{t("botPanel.ui.taskNoMatch", { query: needle })}</p>}
      <div role="list" aria-label={t("botPanel.conversations.title")} className={cn("flex flex-col gap-0.5", smallRowsCls, EVEN_ROOM_AROUND)}>
        <ConversationRows
          kind="list"
          botId={bot.id}
          conversations={needle ? found : conversations}
          grouped={grouped && { ...grouped, withoutProject: shown }}
          onOpen={onOpen}
          onSetMain={readOnly ? undefined : (threadId) => setMainConversation(dispatch, bot.id, threadId)}
          onRename={readOnly ? undefined : (threadId, title) => dispatch({ type: "renameTask", botId: bot.id, threadId, title })}
          onArchive={readOnly ? undefined : (threadId) => dispatch({ type: "updateTask", botId: bot.id, threadId, patch: { archivedAt: Date.now() } })}
          onDelete={readOnly ? undefined : (conversation) => void confirmConversationDelete(askConfirm, conversation).then((confirmed) => {
            if (confirmed) dispatch({ type: "deleteTask", botId: bot.id, threadId: conversation.threadId });
          })}
        />
      </div>
    </Card>
  );
}
