import { Fragment, useState } from "react";
import { Archive, Monitor, Pencil, Star, Trash2 } from "@/icons";

import { cn } from "@/lib/cn";
import { conversationLabel, conversationOfTask, type BotConversation } from "@/lib/bot-conversations";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { nextRename } from "@/lib/rename";
import { haptic } from "@/mobile/haptics";
import { BareField } from "@/components/atoms/BareField";
import { Pressable } from "@/components/atoms/Pressable";
import type { Ask } from "@/components/organisms/app-frame/AskConfirm";
import { createMenuController, MenuContextTrigger, menuGroups, MenuRows, SharedMenu } from "@/components/molecules/Menu";
import { stampClock, threadUpdatedLabel } from "@/lib/thread-times";
import { useRelativeNow } from "@/lib/use-relative-now";
import { useThreadMoveTargets } from "@/components/organisms/computers/BotDeviceMove";
import { moveThreadToDevice } from "@/state/server-data/devices";
import { useProjectRename } from "@/state/server-data/projects";
import { useStore } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import type { GroupedConversations } from "@/lib/project-groups";
import { ChildThreads, ThreadRow, type SwitcherMenu } from "./ChildThreads";
import { projectKey, ProjectRow } from "./ProjectRows";
import { IconButton } from "@/components/atoms/IconButton";
import type { WireDevice } from "../../../../../../packages/shared/device-link";

interface ConversationRowsProps {
  botId: string;
  conversations: readonly BotConversation[];
  grouped?: GroupedConversations;
  kind: "menu" | "list";
  onOpen(threadId: string): void;
  onSetMain?: (threadId: string) => void;
  onDelete?: (conversation: BotConversation) => void;
  onRename?: (threadId: string, title: string) => void;
  onArchive?: (threadId: string) => void;
  childMenu?: SwitcherMenu;
}

export function confirmConversationDelete(ask: Ask, conversation: Pick<BotConversation, "main" | "title">): Promise<boolean> {
  return ask({
    title: t("chat.conversations.deleteConfirm"),
    body: t("confirm.threadDelete", { title: conversationLabel(conversation) }),
    confirmLabel: t("chat.conversations.delete"),
    tone: "danger",
  });
}

export function ConversationRows({ botId, conversations, grouped, kind, onOpen, onSetMain, onDelete, onRename, onArchive, childMenu }: ConversationRowsProps) {
  const now = useRelativeNow();
  const [controller] = useState(() => createMenuController<string>());
  const [renaming, setRenaming] = useState<string | null>(null);
  const store = useStoreRef(), renameProject = useProjectRename();
  const bot = useStore().state.bots.find((one) => one.id === botId), devicesFor = useThreadMoveTargets(bot);
  const moveTo = (threadId: string, { id, name }: WireDevice) => moveThreadToDevice(botId, threadId, id)
    .then(({ afterReply }) => store.dispatch({ type: "notice", notice: { kind: "note", botName: null, movingThread: threadId, text: t(afterReply ? "chat.conversations.movesAfterReply" : "chat.conversations.moving", { name }) } }))
    .catch((error: unknown) => store.dispatch({ type: "error", message: friendlyError(error) }));
  const listed = (threadId: string) => conversations.find((conversation) => conversation.threadId === threadId);
  const conversationOf = (threadId: string) => {
    const task = listed(threadId) ? undefined : bot?.tasks?.find((one) => one.threadId === threadId);
    return bot && task ? conversationOfTask(bot, task) : listed(threadId);
  };
  const hasActions = ({ main }: BotConversation) => Boolean(onDelete || (!main && (onRename || onArchive)));
  const isInProject = (threadId: string) => grouped !== undefined && !grouped.startedUnder.has(threadId);
  const renamedTo = (threadId: string) => (title: string | null) => {
    setRenaming(null);
    if (title) onRename?.(threadId, title);
  };
  const projectOfKey = (key: string) => grouped?.projects.find(({ project }) => projectKey(project.id) === key)?.project;
  const devicesToMoveTo = ({ main, threadId, hostedOn }: BotConversation) => (main || !isInProject(threadId) ? [] : devicesFor(hostedOn));
  const actionsOf = (conversation: BotConversation) => menuGroups([[
    onSetMain && listed(conversation.threadId) && isInProject(conversation.threadId) ? { key: "main", label: t("sidebar.bot.simple.setMainThread"), icon: <Star size={16} />, onSelect: () => onSetMain(conversation.threadId) } : null,
    onRename && !conversation.main ? { key: "rename", label: t("chat.conversations.rename"), icon: <Pencil size={16} />, onSelect: () => setRenaming(conversation.threadId) } : null,
    onRename && devicesToMoveTo(conversation).length ? {
      key: "device", label: t("sidebar.grok.moveToDevice"), icon: <Monitor size={16} />,
      submenu: devicesToMoveTo(conversation).map((device) => ({ key: device.id, label: device.name, onSelect: () => moveTo(conversation.threadId, device) })),
    } : null,
    onArchive && !conversation.main ? { key: "archive", label: t("chat.conversations.archive"), icon: <Archive size={16} />, disabled: conversation.busy, onSelect: () => onArchive(conversation.threadId) } : null,
    onDelete ? { key: "delete", label: t("chat.conversations.delete"), icon: <Trash2 size={16} />, danger: true, disabled: conversation.busy, onSelect: () => onDelete(conversation) } : null,
  ]]);
  return (
    <SharedMenu
      controller={controller}
      label={(key) => t("task.actions", { title: projectOfKey(key)?.name ?? conversationLabel(conversationOf(key) ?? { main: false, title: "" }) })}
      onShownFor={(threadId) => { if (threadId) haptic("hold"); }}
      triggerArea={<>{(grouped?.withoutProject ?? conversations).map((conversation) => (
        <Fragment key={conversation.threadId}>
          <ConversationRow conversation={conversation} menu={kind === "menu"} now={now} hasActions={hasActions(conversation)} isRenaming={renaming === conversation.threadId} onOpen={onOpen} onSetMain={onSetMain}
            onRenamed={renamedTo(conversation.threadId)} />
          {grouped && <ChildThreads started={grouped.startedUnder.get(conversation.threadId) ?? []} level={conversation.threadId} unnamedBotIds={[botId]} openId={bot?.threadId} menu={childMenu} />}
        </Fragment>
      ))}
      {grouped?.projects.map((group) => {
        const key = projectKey(group.project.id);
        const renamed = (name: string | null) => {
          setRenaming(null);
          if (name) renameProject(group.project.id, name).catch((error) => store.dispatch({ type: "error", message: friendlyError(error) }));
        };
        return (
          <ProjectRow key={key} group={group} menu={kind === "menu"} openId={bot?.threadId} renameField={renaming === key && <NameField label={t("sidebar.grok.rename")} title={group.project.name} onDone={renamed} className="rounded-field py-1 pe-2 font-medium" />}>
            {(node, branch) => {
              const conversation = conversationOf(node.id), named = node.botId !== botId;
              if (!conversation) return <ThreadRow node={node} branch={branch} named={named} menu={childMenu} />;
              if (renaming === node.id) return <RenameField title={conversation.title} onDone={renamedTo(node.id)} />;
              return (
                <MenuContextTrigger payload={node.id} disabled={!hasActions(conversation)} data-conversation={node.id} className="rounded-field data-open:bg-ink/[0.05]">
                  <ThreadRow node={node} branch={branch} named={named} menu={childMenu} own={listed(node.id) && { current: conversation.current, unread: conversation.unread, onOpen: () => onOpen(node.id) }} />
                </MenuContextTrigger>
              );
            }}
          </ProjectRow>
        );
      })}</>}
    >
      {(key) => {
        if (projectOfKey(key)) return <MenuRows rows={[{ key: "rename", label: t("sidebar.grok.rename"), icon: <Pencil size={16} />, onSelect: () => setRenaming(key) }]} />;
        const conversation = conversationOf(key);
        return conversation && <MenuRows rows={actionsOf(conversation)} />;
      }}
    </SharedMenu>
  );
}

function RenameField({ title, onDone }: { title: string; onDone: (title: string | null) => void }) {
  return <NameField label={t("chat.conversations.rename")} title={title} onDone={onDone} className="min-h-[34px] rounded-field py-1 pl-2 pr-1 ring-2 ring-focus touch:min-h-11" />;
}

function NameField({ label, title, onDone, className }: { label: string; title: string; onDone: (title: string | null) => void; className: string }) {
  const [draft, setDraft] = useState(title);
  const commit = () => onDone(nextRename(title, draft));
  return (
    <BareField
      autoFocus
      value={draft}
      maxLength={80}
      aria-label={label}
      data-conversation-rename=""
      onValueChange={setDraft}
      onBlur={commit}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") { event.preventDefault(); commit(); }
        if (event.key === "Escape") { event.preventDefault(); onDone(null); }
      }}
      className={cn("min-w-0 flex-1 text-label leading-[18px]", className)}
    />
  );
}

function ConversationRow({ conversation, menu, now, hasActions, isRenaming, onOpen, onSetMain, onRenamed }: {
  conversation: BotConversation;
  menu: boolean;
  now: number;
  hasActions: boolean;
  isRenaming: boolean;
  onOpen(threadId: string): void;
  onSetMain?: (threadId: string) => void;
  onRenamed: (title: string | null) => void;
}) {
  const label = conversationLabel(conversation);
  const stamped = stampClock(conversation.at, now);
  const ago = conversation.at > 0 ? threadUpdatedLabel(conversation.at, stamped ?? now) : "";

  return (
    <MenuContextTrigger
      payload={conversation.threadId}
      disabled={!hasActions || isRenaming}
      role={menu ? "none" : "listitem"}
      data-conversation={conversation.threadId}
      data-conversation-main={conversation.main ? "" : undefined}
      className={cn("group/conversation relative flex min-h-[34px] items-center rounded-field hover:bg-ink/[0.06] has-[:focus-visible]:bg-ink/[0.06] data-open:bg-ink/[0.05]", conversation.current && "bg-ink/[0.05]")}
    >
      {isRenaming ? <RenameField title={conversation.title} onDone={onRenamed} /> : <Pressable
        role={menu ? "menuitem" : undefined}
        aria-current={conversation.current ? "true" : undefined}
        data-conversation-open=""
        onClick={() => onOpen(conversation.threadId)}
        className={cn(
          "flex min-h-[34px] min-w-0 flex-1 items-center gap-2 rounded-field py-1 pl-2 pr-1 text-left text-label text-ink focus-visible:bg-transparent! focus-visible:bg-none! touch:min-h-11",
          conversation.current && "font-medium",
        )}
      >
        <span dir="auto" className="min-w-0 flex-1 truncate">{label}</span>
        {conversation.unread && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />}
        {conversation.unread && <span className="sr-only">{t("sidebar.unread")}</span>}
        {ago && <time className="shrink-0 text-small font-normal text-ink-tertiary">{ago}</time>}
      </Pressable>}
      {conversation.main ? (
        <span className="flex size-7 shrink-0 items-center justify-center text-ink-secondary touch:size-11" title={t("chat.conversations.main")}>
          <Star size={13} fill="currentColor" aria-hidden="true" />
        </span>
      ) : onSetMain && !conversation.group ? (
        <span className="inline-flex shrink-0 opacity-0 transition-opacity duration-fast group-hover/conversation:opacity-100 focus-within:opacity-100 touch:mx-2 touch:opacity-100">
          <IconButton size="row" label={t("sidebar.bot.simple.setMainThread")} data-conversation-set-main="" onClick={() => onSetMain(conversation.threadId)}>
            <Star size={13} />
          </IconButton>
        </span>
      ) : <span className="size-7 shrink-0 touch:size-11" aria-hidden="true" />}
    </MenuContextTrigger>
  );
}
