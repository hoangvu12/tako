import { useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Check, RotateCcw, Shrink, SquarePen } from "@/icons";

import { botConversations, CONVERSATION_SEARCH_FROM, filterConversations, setMainConversation } from "@/lib/bot-conversations";
import { descendantThreadIds } from "@/lib/child-threads";
import { resetConversation } from "@/lib/composer-chat-commands";
import { t } from "@/lib/i18n";
import { compactsWhenIdle, compactThread, openCompactableChat, ownCompactIdleAfterToggle } from "@/lib/thread-compaction";
import { openBotThread } from "@/state/thread-navigation";
import { useStore, type Bot } from "@/state/store";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { BotDmRows } from "@/components/organisms/bot-panel/BotDms";
import { confirmConversationDelete, ConversationRows } from "./ConversationRows";
import { useNewDeviceThread } from "@/components/organisms/computers/DeviceMenu";
import { Popover } from "@/components/molecules/Popover";
import { HEADING } from "@/components/molecules/popup-look";

const NEW_ITEM = "flex min-h-[34px] w-full items-center gap-2 rounded-[10px] px-2 py-1 text-left text-[13px] leading-[18px] text-ink hover:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus touch:min-h-11";

const typesWithoutOnScreenKeyboard = () => window.matchMedia?.("(pointer: fine)").matches;

function firstFocus(sheet: HTMLElement | null) {
  const search = typesWithoutOnScreenKeyboard() ? sheet?.querySelector<HTMLElement>("[data-conversation-search]") : null;
  return search ?? sheet?.querySelector<HTMLElement>("[aria-current=true]") ?? sheet?.querySelector<HTMLElement>("[role=menuitem]") ?? null;
}

function walkRows(event: KeyboardEvent<HTMLDivElement>) {
  if (!event.currentTarget.contains(event.target as Node)) return;
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
  if (event.target instanceof HTMLInputElement && (event.key === "Home" || event.key === "End")) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]")];
  if (!items.length) return;
  event.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
    : event.key === "ArrowDown" ? (at + 1) % items.length : (at <= 0 ? items.length : at) - 1;
  items[next]!.focus();
}

export function ConversationSwitcher({ bot, open, onClose, anchor }: {
  bot: Bot;
  open: boolean;
  onClose: (refocus: boolean) => void;
  anchor: RefObject<HTMLElement | null>;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  return (
    <Popover
      open={open}
      onClose={onClose}
      anchor={anchor}
      sheet={sheet}
      align="center"
      role="menu"
      label={t("botPanel.conversations.title")}
      initialFocus={() => firstFocus(sheet.current)}
      onKeyDown={walkRows}
      data-conversation-switcher=""
      className="max-h-[min(380px,var(--available-height))] w-[300px] max-w-[calc(100vw-24px)] gap-0.5 overflow-y-auto overscroll-contain p-1.5"
    >
      <Conversations bot={bot} onClose={onClose} />
    </Popover>
  );
}

function Conversations({ bot, onClose }: { bot: Bot; onClose: (refocus: boolean) => void }) {
  const { state, dispatch } = useStore();
  const askConfirm = useAskOnBotDevice();
  const newOnDevice = useNewDeviceThread();
  const compactableTask = openCompactableChat(bot);
  const [query, setQuery] = useState("");
  const all = botConversations(bot);
  const searchable = all.length >= CONVERSATION_SEARCH_FROM;

  const needle = searchable ? query.trim() : "";
  const nestedIds = new Set(all.flatMap((conversation) => descendantThreadIds(state.bots, conversation.threadId)));
  const conversations = needle ? filterConversations(all, needle) : all.filter((conversation) => !nestedIds.has(conversation.threadId));

  const openConversation = (threadId: string) => {
    if (threadId !== bot.threadId) openBotThread(dispatch, bot, threadId);
    onClose(false);
  };

  return (
    <>
      <div className={HEADING}>{t("botPanel.conversations.title")}</div>
      {searchable && (
        <input
          type="search"
          data-conversation-search=""
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && needle && conversations.length === 1) { event.preventDefault(); openConversation(conversations[0]!.threadId); return; }
            if (event.key !== "Escape" || !query) return;
            event.preventDefault();
            event.stopPropagation();
            setQuery("");
          }}
          placeholder={t("botPanel.conversations.search")}
          aria-label={t("botPanel.conversations.searchPlaceholder", { name: bot.name })}
          className="mx-0.5 mb-1 h-8 shrink-0 rounded-[10px] [&::-webkit-search-cancel-button]:appearance-none bg-ink/[0.05] px-2.5 text-[13px] leading-[18px] text-ink placeholder:text-ink-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus touch:h-10"
        />
      )}
      {needle && conversations.length === 0 && (
        <p className="px-2 py-2 text-[13px] leading-[18px] text-ink-secondary">{t("botPanel.ui.taskNoMatch", { query: needle })}</p>
      )}
      <ConversationRows
        kind="menu"
        botId={bot.id}
        conversations={conversations}
        childMenu={needle ? undefined : { bot, onOpened: () => onClose(false) }}
        onOpen={openConversation}
        onSetMain={(threadId) => setMainConversation(dispatch, bot.id, threadId)}
        onDelete={(conversation) => {
          onClose(true);
          void confirmConversationDelete(askConfirm, conversation).then((confirmed) => {
            if (confirmed) dispatch({ type: "deleteTask", botId: bot.id, threadId: conversation.threadId });
          });
        }}
        onRename={(threadId, title) => dispatch({ type: "renameTask", botId: bot.id, threadId, title })}
      />
      {!needle && <BotDmRows bot={bot} menu={{ bot, onOpened: () => onClose(false) }} />}
      <div role="separator" className="mx-2 my-1 h-[0.5px] shrink-0 bg-ink/[0.12]" />
      {compactableTask && (
        <>
          <button type="button" role="menuitem" data-conversation-compact="" onClick={() => { onClose(false); compactThread(bot.id, bot.threadId, "", dispatch); }} className={NEW_ITEM}>
            <Shrink size={14} aria-hidden="true" className="shrink-0 text-ink-secondary" />
            <span className="truncate">{t("chat.compact.menu")}</span>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={compactsWhenIdle(compactableTask, state.config)} data-conversation-compact-idle=""
            onClick={() => dispatch({ type: "setTaskCompactIdle", botId: bot.id, threadId: bot.threadId, compactIdle: ownCompactIdleAfterToggle(compactableTask, state.config) })} className={NEW_ITEM}>
            <span aria-hidden="true" className="flex size-3.5 shrink-0 items-center justify-center text-ink-secondary">{compactsWhenIdle(compactableTask, state.config) && <Check size={14} />}</span>
            <span className="truncate">{t("chat.compactIdle.menu")}</span>
          </button>
        </>
      )}
      <button type="button" role="menuitem" data-conversation-reset="" onClick={() => { onClose(false); void resetConversation(askConfirm, bot.id, bot.threadId, dispatch); }} className={NEW_ITEM}>
        <RotateCcw size={14} aria-hidden="true" className="shrink-0 text-ink-secondary" />
        <span className="truncate">{t("chat.reset.menu")}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        data-conversation-new=""
        onClick={() => {
          dispatch({ type: "newTask", botId: bot.id });
          onClose(false);
        }}
        className={NEW_ITEM}
      >
        <SquarePen size={14} aria-hidden="true" className="shrink-0 text-ink-secondary" />
        <span className="truncate">{t("botPanel.conversations.new")}</span>
      </button>
      {newOnDevice && (
        <button type="button" role="menuitem" data-conversation-new-on-device="" onClick={() => { onClose(false); newOnDevice(bot.id); }} className={NEW_ITEM}>
          <SquarePen size={14} aria-hidden="true" className="shrink-0 text-ink-secondary" />
          <span className="truncate">{t("deviceMenu.newThread")}</span>
        </button>
      )}
    </>
  );
}
