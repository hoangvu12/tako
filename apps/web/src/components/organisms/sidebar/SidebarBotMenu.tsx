import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { Spinner } from "@/components/atoms/Spinner";
import { createMenuController, menuGroups, MenuRows, SharedMenu, type MenuRow } from "@/components/molecules/Menu";
import { Problem } from "@/components/molecules/Problem";
import { useAskDialog, type Ask } from "@/components/organisms/app-frame/AskConfirm";
import { OfflineInMenu } from "@/components/organisms/app-frame/OfflineDevice";
import { openBotSettingsPage } from "@/components/organisms/bot-panel/panel-link";
import { moveBotToDevice, useMoveTargets } from "@/components/organisms/computers/BotDeviceMove";
import { useNewDeviceThread } from "@/components/organisms/computers/DeviceMenu";
import { copyText } from "@/lib/copy-text";
import { botUnreadThreadIds, markBotRead } from "@/lib/folder-read";
import { t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { friendlyError } from "@/lib/plain-error";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { api, useStore, type Bot } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { departmentNames, moveBotsToSection, useMayMoveBots } from "./bot-sections";
import { showDefaultBot } from "./DefaultBotControls";
import { sameContent } from "./same";

export const botMenu = createMenuController<string>();

const icon = (name: IconName) => <Icon name={name} size={16} />;

interface BotMenuActions {
  onArchive: (bot: Bot) => void;
  onReplaceMain?: () => void;
  onDelete: (bot: Bot) => void;
  onRename?: (botId: string) => void;
  onNewSection?: (botId: string) => void;
}

function useSectionRow(bot: Bot, onNewSection: BotMenuActions["onNewSection"]): MenuRow | null {
  const { state, dispatch } = useStore();
  if (!useMayMoveBots()) return null;
  const current = bot.section?.trim() ?? "";
  const names = departmentNames(state);
  if (!names.length && !current) return onNewSection ? { key: "move", label: t("sidebar.grok.moveToNewSection"), icon: icon("folder-plus"), onSelect: () => onNewSection(bot.id) } : null;
  const section = (name: string): MenuRow => ({ key: `section:${name}`, label: name || t("sidebar.grok.unassigned"), icon: icon("folder"), checked: name === current, onSelect: () => moveBotsToSection(dispatch, [bot.id], name) });
  return {
    key: "move", label: t("sidebar.grok.moveTo"), icon: icon("folder"),
    submenu: [
      ...names.map(section),
      section(""),
      ...(onNewSection ? [{ key: "new-section", label: t("sidebar.grok.createSection"), icon: icon("folder-plus"), startsGroup: true, onSelect: () => onNewSection(bot.id) }] : []),
    ],
  };
}

function useDeviceRow(bot: Bot, ask: Ask): MenuRow | null {
  const { dispatch } = useStore();
  const devices = useMoveTargets(useMayMoveBots() ? bot : undefined);
  if (!devices.length || bot.movedTo || bot.defaultBot) return null;
  const askAlone: Ask = (question) => { botMenu.close(); return ask(question); };
  return {
    key: "device", label: t("sidebar.grok.moveToDevice"), icon: icon("device-desktop"),
    submenu: devices.map((device) => ({
      key: device.id, label: device.name, icon: icon("device-desktop"),
      onSelect: () => moveBotToDevice(bot, device, askAlone).catch((error: unknown) => dispatch({ type: "error", message: friendlyError(error) })),
    })),
  };
}

function useLeaveRows(bot: Bot, { onArchive, onDelete, onReplaceMain }: Pick<BotMenuActions, "onArchive" | "onDelete" | "onReplaceMain">): (MenuRow | null | undefined)[] {
  const { state, dispatch } = useStore();
  const isMain = useMainBot()?.id === bot.id;
  const isMember = useOwnerOrAdmin() === false;
  const isLast = state.bots.filter((one) => !one.hidden).length <= 1;
  const isDeleting = state.deletingBots[bot.id] === true;
  const archive: MenuRow = {
    key: "hide", label: t("sidebar.grok.hide"), icon: icon("eye-slash"), disabled: Boolean(bot.chiefOfStaff) || isLast,
    title: bot.chiefOfStaff ? t("sidebar.bot.archiveBlockedChief") : isLast ? t("sidebar.bot.archiveBlockedLast") : undefined,
    onSelect: () => onArchive(bot),
  };
  const remove: MenuRow = isDeleting
    ? { key: "delete", label: t("sidebar.bot.deleteChecking"), title: t("sidebar.bot.deleteCheckingTitle"), icon: <Spinner />, danger: true, disabled: true }
    : { key: "delete", label: t("sidebar.grok.delete"), icon: icon("trash"), danger: true, onSelect: () => onDelete(bot) };
  return [
    bot.defaultBot
      ? { key: "hide", label: t("defaultBot.hide"), title: t("defaultBot.hideHint"), icon: icon("eye-slash"), onSelect: () => showDefaultBot(dispatch, bot, false) }
      : !isMember && !isMain && archive,
    isMember ? null : isMain ? onReplaceMain && { key: "replace", label: t("mainBot.replace"), icon: icon("arrows-swap"), onSelect: onReplaceMain } : remove,
  ].map((row) => row || null);
}

const useBot = (botId: string | null) => useStorePart((state) => state.bots.find((one) => one.id === botId));

function BotRows({ botId, ...menu }: BotMenuActions & { botId: string; ask: Ask }) {
  const bot = useBot(botId);
  return bot && <ShownBotRows bot={bot} {...menu} />;
}

function ShownBotRows({ bot, ask, onRename, ...actions }: BotMenuActions & { bot: Bot; ask: Ask }) {
  const { dispatch } = useStore();
  const newOnDevice = useNewDeviceThread();
  const isMember = useOwnerOrAdmin() === false;
  const [readFailed, setReadFailed] = useState(false);
  const read = async () => {
    setReadFailed(false);
    try {
      await markBotRead(bot, api, (updated) => dispatch({ type: "botPatched", bot: updated }));
    } catch (error) {
      console.warn("[mark read]", error);
      setReadFailed(true);
      throw error;
    }
  };
  const online = (rows: (MenuRow | null | undefined)[]) => rows.map((row) => row && { ...row, disabled: row.disabled || bot.deviceOffline });
  const groups = [
    online([
      { key: "pin", label: t(bot.pinned ? "sidebar.bot.unpin" : "sidebar.bot.pin"), icon: icon(bot.pinned ? "pin-slash" : "pin"), onSelect: () => dispatch({ type: "updateBot", botId: bot.id, patch: { pinned: !bot.pinned } }) },
      useSectionRow(bot, actions.onNewSection),
      useDeviceRow(bot, ask),
      botUnreadThreadIds(bot).length > 0
        ? { key: "read", label: t("sidebar.grok.markRead"), icon: icon("bell"), onSelect: read }
        : { key: "read", label: t("sidebar.grok.markUnread"), icon: icon("bell-dot"), onSelect: () => dispatch({ type: "markUnread", botId: bot.id }) },
    ]),
    online([
      onRename ? { key: "rename", label: t("sidebar.grok.renameBot"), icon: icon("pencil-square"), onSelect: () => onRename(bot.id) } : null,
      newOnDevice && !isMember ? { key: "new-on-device", label: t("deviceMenu.newThread"), icon: icon("pencil-square"), onSelect: () => newOnDevice(bot.id) } : null,
    ]),
    [{ key: "copy", label: t("sidebar.copyConversationId"), icon: icon("copy"), onSelect: () => void copyText(bot.threadId) }],
    [{ key: "settings", label: t("sidebar.grok.botSettings"), icon: icon("gear"), onSelect: () => openBotSettingsPage(dispatch, bot.id) }],
    online(useLeaveRows(bot, actions)),
  ];
  return (
    <>
      {bot.deviceOffline && <OfflineInMenu of={bot} />}
      <MenuRows rows={menuGroups(groups)} />
      {readFailed && <Problem at="inline" className="px-2 py-1.5">{t("sidebar.bot.markAllReadFailed")}</Problem>}
    </>
  );
}

export function BotMenu({ children, ...actions }: BotMenuActions & { children?: ReactNode }) {
  const [shownFor, setShownFor] = useState<string | null>(null);
  const [ask, question] = useAskDialog(useBot(shownFor));
  const names = useStorePart((state) => state.bots.map(({ id, name }) => ({ id, name })), sameContent);
  return (
    <>
      {question}
      <SharedMenu controller={botMenu} triggerArea={children} onShow={setShownFor} label={(botId) => t("sidebar.bot.actions", { name: names.find((one) => one.id === botId)?.name ?? "" })}>
        {(botId) => <BotRows key={botId} botId={botId} ask={ask} {...actions} />}
      </SharedMenu>
    </>
  );
}
