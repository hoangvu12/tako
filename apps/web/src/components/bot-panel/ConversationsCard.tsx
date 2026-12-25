import { useState } from "react";

import { hasChildThreads } from "@/lib/child-threads"; import { botConversations, CONVERSATION_SEARCH_FROM, filterConversations, setMainConversation, type BotConversation } from "@/lib/bot-conversations";
import { t } from "@/lib/i18n";
import { usePhoneLayout } from "@/lib/use-media-query";
import { useStore, type Bot } from "@/state/store";
import { openBotThread } from "@/state/thread-navigation";
import { useAskOnBotDevice } from "../AskConfirm";
import { confirmConversationDelete, ConversationRows } from "../ConversationRows";
import { SearchField } from "../ui/SearchField";
import { Card, LabelAction } from "./rows";

const SHOWN = 5;

export interface ConversationsListProps {
  botId: string;
  /** Named in the search placeholder: the bot's. */
  name: string;
  conversations: readonly BotConversation[];
  onOpen: (threadId: string) => void;
  onSetMain?: (threadId: string) => void;
  onRename?: (threadId: string, title: string) => void;
  onArchive?: (threadId: string) => void;
  onDelete?: (conversation: BotConversation) => void;
}

/** A bot's conversations as the panel's card lists them: search, the newest few, then the rest. Absent with
 * one conversation, where the chat itself is the whole list. */
export function ConversationsList({ botId, name, conversations, onOpen, onSetMain, onRename, onArchive, onDelete }: ConversationsListProps) {
  const { state } = useStore();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  if (conversations.length < 2 && !hasChildThreads(state.bots, conversations.map((entry) => entry.threadId))) return null;
  const searchable = conversations.length >= CONVERSATION_SEARCH_FROM;
  const needle = searchable ? query.trim() : "";
  const hidden = needle ? 0 : Math.max(0, conversations.length - SHOWN);
  const listed = needle ? filterConversations(conversations, needle)
    : expanded || !hidden ? conversations : conversations.filter((entry, index) => index < SHOWN || entry.current);
  const more = conversations.length - listed.length;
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
              if (event.key === "Enter" && needle && listed.length === 1) { event.preventDefault(); onOpen(listed[0]!.threadId); }
            }}
            label={t("botPanel.conversations.searchPlaceholder", { name })}
            placeholder={t("botPanel.conversations.search")}
          />
        </div>
      )}
      {needle && listed.length === 0 && <p className="px-2 py-2 text-[13px] text-ink-secondary">{t("botPanel.ui.taskNoMatch", { query: needle })}</p>}
      <div role="list" aria-label={t("botPanel.conversations.title")} className="flex flex-col gap-0.5">
        <ConversationRows
          kind="list"
          botId={botId}
          conversations={listed}
          onOpen={onOpen}
          onSetMain={onSetMain}
          onRename={onRename}
          onArchive={onArchive}
          onDelete={onDelete}
        />
      </div>
    </Card>
  );
}

/** The bot's conversations in its panel, once it has more than one: the same rows as the header switcher. */
export function ConversationsCard({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const askConfirm = useAskOnBotDevice();
  const phone = usePhoneLayout();
  const readOnly = bot.yourAccess === "view" || bot.deviceOffline;
  return (
    <ConversationsList
      botId={bot.id}
      name={bot.name}
      conversations={botConversations(bot)}
      onOpen={(threadId) => {
        if (threadId !== bot.threadId) openBotThread(dispatch, bot, threadId);
        if (phone) dispatch({ type: "toggleSettings", open: false });
      }}
      onSetMain={readOnly ? undefined : (threadId) => setMainConversation(dispatch, bot.id, threadId)}
      onRename={readOnly ? undefined : (threadId, title) => dispatch({ type: "renameTask", botId: bot.id, threadId, title })}
      onArchive={readOnly ? undefined : (threadId) => dispatch({ type: "updateTask", botId: bot.id, threadId, patch: { archivedAt: Date.now() } })}
      onDelete={readOnly ? undefined : (conversation) => void confirmConversationDelete(askConfirm, conversation).then((confirmed) => {
        if (confirmed) dispatch({ type: "deleteTask", botId: bot.id, threadId: conversation.threadId });
      })}
    />
  );
}
