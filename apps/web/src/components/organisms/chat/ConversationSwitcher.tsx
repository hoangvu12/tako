import { useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Check, RotateCcw, Shrink, SquarePen } from "@/icons";

import { botConversations, CONVERSATION_SEARCH_FROM, filterConversations, setMainConversation } from "@/lib/bot-conversations";
import { descendantThreadIds } from "@/lib/child-threads";
import { resetConversation } from "@/lib/composer-chat-commands";
import { t } from "@/lib/i18n";
import { groupByProject } from "@/lib/project-groups";
import { compactsWhenIdle, compactThread, openCompactableChat, ownCompactIdleAfterToggle } from "@/lib/thread-compaction";
import { useProjects } from "@/state/server-data/projects";
import { openBotThread } from "@/state/thread-navigation";
import { useStore, type Bot } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { TextField } from "@/components/atoms/TextField";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { BotDmRows } from "@/components/organisms/bot-panel/BotDms";
import { confirmConversationDelete, ConversationRows } from "./ConversationRows";
import { useNewDeviceThread } from "@/components/organisms/computers/DeviceMenu";
import { Popover } from "@/components/molecules/Popover";
import { typesWithoutOnScreenKeyboard } from "@/lib/on-screen-keyboard";
import { HEADING } from "@/components/molecules/popup-look";

function SwitcherRow({ icon, isOn, label, onClick, ...hook }: {
  icon?: ReactNode;
  isOn?: boolean;
  label: string;
  onClick: () => void;
  [hook: `data-${string}`]: string;
}) {
  return (
    <Pressable {...hook} role={isOn === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={isOn} onClick={onClick}
      className="flex min-h-[34px] w-full items-center gap-2 rounded-field px-2 py-1 text-start text-label text-ink hover:bg-fill touch:min-h-11">
      <span aria-hidden="true" className="flex size-3.5 shrink-0 items-center justify-center text-ink-secondary">{isOn ? <Check size={14} /> : icon}</span>
      <span className="truncate">{label}</span>
    </Pressable>
  );
}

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
      className="max-h-[min(380px,var(--available-height))] touch:max-h-[min(384px,var(--available-height))] w-[300px] max-w-[calc(100vw-24px)] gap-0.5 overflow-y-auto overscroll-contain p-1.5"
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
  const projects = useProjects().value?.projects ?? [];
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
        <TextField
          type="search"
          data-conversation-search=""
          value={query}
          onValueChange={setQuery}
          onKeyDown={(event) => {
            if (event.key === "Enter" && needle && conversations.length === 1) { event.preventDefault(); openConversation(conversations[0]!.threadId); return; }
            if (event.key !== "Escape" || !query) return;
            event.preventDefault();
            event.stopPropagation();
            setQuery("");
          }}
          placeholder={t("botPanel.conversations.search")}
          aria-label={t("botPanel.conversations.searchPlaceholder", { name: bot.name })}
          className="mx-0.5 mb-1 w-auto shrink-0"
        />
      )}
      {needle && conversations.length === 0 && (
        <p className="px-2 py-2 text-label text-ink-secondary">{t("botPanel.ui.taskNoMatch", { query: needle })}</p>
      )}
      <ConversationRows
        kind="menu"
        botId={bot.id}
        conversations={conversations}
        grouped={needle ? undefined : groupByProject(state.bots, bot, conversations, projects)}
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
          <SwitcherRow data-conversation-compact="" icon={<Shrink size={14} />} label={t("chat.compact.menu")} onClick={() => { onClose(false); compactThread(bot.id, bot.threadId, "", dispatch); }} />
          <SwitcherRow data-conversation-compact-idle="" isOn={compactsWhenIdle(compactableTask, state.config)} label={t("chat.compactIdle.menu")}
            onClick={() => dispatch({ type: "setTaskCompactIdle", botId: bot.id, threadId: bot.threadId, compactIdle: ownCompactIdleAfterToggle(compactableTask, state.config) })} />
        </>
      )}
      <SwitcherRow data-conversation-reset="" icon={<RotateCcw size={14} />} label={t("chat.reset.menu")} onClick={() => { onClose(false); void resetConversation(askConfirm, bot.id, bot.threadId, dispatch); }} />
      <SwitcherRow data-conversation-new="" icon={<SquarePen size={14} />} label={t("botPanel.conversations.new")} onClick={() => { dispatch({ type: "newTask", botId: bot.id }); onClose(false); }} />
      {newOnDevice && <SwitcherRow data-conversation-new-on-device="" icon={<SquarePen size={14} />} label={t("deviceMenu.newThread")} onClick={() => { onClose(false); newOnDevice(bot.id); }} />}
    </>
  );
}
