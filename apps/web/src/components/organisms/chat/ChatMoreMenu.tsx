import { useEffect, useMemo, useState } from "react";
import { Copy, Cpu, Download, Gauge, Monitor, MoreHorizontal, Search, UserRound } from "@/icons";
import { currentTaskBot, useStore, visibleMessages, type Bot } from "@/state/store";
import { requestChatFind, useChatFindOpen } from "@/lib/chat-find";
import { usageSummary } from "@/lib/chat-usage-summary";
import {
  downloadMarkdownTranscript,
  formatTranscriptMarkdown,
  transcriptFilename,
} from "@/lib/export-transcript";
import { cn } from "@/lib/cn";
import { COPY_FEEDBACK_MS, copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { answeringModelName } from "@/lib/simple-model-menu";
import { answeringModel } from "@/lib/thread-backup";
import { ELEVATED_CONTROL, ELEVATED_HOVER } from "@/components/atoms/elevated";
import { ShortcutHint } from "@/components/atoms/ShortcutHint";
import { Menu, menuGroups, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import { openBotSettings } from "@/components/organisms/bot-panel/panel-link";
import { UsageBars } from "@/components/organisms/usage/EngineUsage";

export function useChatMoreItems(profile: Bot, phoneHeader = false): { items: MenuRow[]; on: boolean } {
  const bot = useMemo(() => currentTaskBot(profile), [profile]);
  const messages = useMemo(() => visibleMessages(bot), [bot]);
  const { state, dispatch } = useStore();
  const findOpen = useChatFindOpen(bot.threadId);
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!copyStatus) return;
    const timer = window.setTimeout(() => setCopyStatus(null), COPY_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);
  const usage = usageSummary(bot, state.instances);
  const hasMessages = messages.length > 0;
  const transcript = () => formatTranscriptMarkdown({ title: bot.name, messages, botName: bot.name });
  const selection = profile.modelSelection;
  const modelName = phoneHeader && selection ? answeringModelName(state.instances, answeringModel(profile, bot.threadId, selection)) : "";
  const items = menuGroups([
    [
      phoneHeader ? { key: "profile", label: t("chat.openProfile"), icon: <UserRound size={16} />, onSelect: () => dispatch({ type: "toggleSettings", open: true }) } : null,
      { key: "find", label: t("chat.find"), icon: <Search size={16} />, current: findOpen, end: <ShortcutHint id="find-conversation" />, onSelect: () => requestChatFind(bot.threadId) },
      phoneHeader ? {
        key: "model", label: t("chat.model"), icon: <Cpu size={16} />,
        end: <span className="flex items-center gap-1.5">{modelName}<UsageBars engine={selection?.instanceId} hover={false} /></span>,
        onSelect: () => openBotSettings(dispatch, "model"),
      } : null,
      phoneHeader ? {
        key: "computer", label: t("chat.computer"), icon: <Monitor size={16} />, current: state.settingsOpen && state.botSettingsSection === "computer",
        onSelect: () => dispatch({ type: "toggleComputer", open: true }),
      } : null,
    ],
    [
      {
        key: "copy", heading: t("chat.export.heading"), label: t("chat.export.copy"), icon: <Copy size={16} />, disabled: !hasMessages, keepsOpen: true,
        end: copyStatus && <span role="status">{t(copyStatus === "copied" ? "chat.export.copied" : "chat.export.copyFailed")}</span>,
        onSelect: () => { void copyText(transcript()).then((result) => setCopyStatus(result === "copied" ? "copied" : "failed")); },
      },
      { key: "download", label: t("chat.export.download"), icon: <Download size={16} />, disabled: !hasMessages, onSelect: () => downloadMarkdownTranscript(transcriptFilename(bot.name), transcript()) },
    ],
    [usage && {
      key: "usage", label: t("chat.usage.menu"), icon: <Gauge size={16} />,
      end: <span title={usage.detail} data-testid="usage-chip">{usage.short}</span>,
      onSelect: () => dispatch({ type: "toggleAppSettings", open: true, section: "usage" }),
    }],
  ]);
  return { items, on: findOpen };
}

function RoundChatMoreMenu({ bot, phoneHeader }: { bot: Bot; phoneHeader: boolean }) {
  const { items, on } = useChatMoreItems(bot, phoneHeader);
  return (
    <Menu label={t("chat.more")} rows={items}>
      <MenuTrigger
        aria-label={t("chat.more")}
        title={t("chat.more")}
        data-testid="chat-more"
        className={cn(
          "flex size-8 items-center justify-center rounded-full aria-expanded:text-accent",
          ELEVATED_CONTROL, ELEVATED_HOVER,
          "max-md:size-10 max-md:border max-md:border-transparent max-md:bg-card",
          on ? "text-accent" : "text-ink",
        )}
      >
        <MoreHorizontal size={16} />
      </MenuTrigger>
    </Menu>
  );
}

export function ChatMoreMenu({ bot, phoneHeader = false }: { bot: Bot; phoneHeader?: boolean }) {
  return <RoundChatMoreMenu key={bot.threadId} bot={bot} phoneHeader={phoneHeader} />;
}
