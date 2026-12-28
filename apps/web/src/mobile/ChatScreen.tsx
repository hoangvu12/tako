import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Monitor } from "../icons";
import { useStore, type Bot } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { ChatView } from "@/components/organisms/chat/ChatView";
import { BotAvatar } from "@/components/atoms/Avatar";
import { botConversations, conversationLabel } from "@/lib/bot-conversations";
import { ConversationSwitcher } from "@/components/organisms/chat/ConversationSwitcher";
import { useComputerInUse } from "@/state/server-data/computer-in-use";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOwnerRecord } from "@/lib/owner-record";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { BackGlyph, RoundButton } from "./RoundButton";
import { ConnectionPill, useLiveConnection } from "./connection/ConnectionProblem";
import { useSteadyNotice } from "./connection/connection-notice";
import { PhoneChatMenu } from "./PhoneChatMenu";
import { installMessageTimes } from "./message-times";
import { installSwipeReply } from "./swipe-reply";
import { PhoneCallInChat } from "./call/PhoneCall";
import { useShownCall } from "@/components/organisms/voice/call/shown-call";

const PRESS_CLICK_MS = 1000;

function OpenProfile({ bot, onOpen, alone = false }: { bot: Bot; onOpen: () => void; alone?: boolean }) {
  const pressedAt = useRef(-Infinity);
  return (
    <Pressable
      onPointerDown={(event) => { if (event.button === 0) { pressedAt.current = performance.now(); onOpen(); } }}
      onClick={() => { if (performance.now() - pressedAt.current > PRESS_CLICK_MS) onOpen(); }}
      data-glass={alone ? "title" : undefined}
      aria-label={t("mobile.chat.openProfile", { name: bot.name })}
      className={cn("mobile-press flex min-w-0 items-center gap-2 rounded-full", alone ? "m-glass pointer-events-auto h-11 max-w-[calc(100vw-136px)] pl-2.5 pr-4 text-ink" : "h-full max-w-[55%] shrink-0 pl-2 pr-0.5")}
    >
      <span data-glass-avatar="" className="flex shrink-0"><BotAvatar bot={bot} size={24} state="idle" animated={false} /></span>
      <span data-glass-name="" className="min-w-0 truncate text-title font-medium">{bot.name}</span>
    </Pressable>
  );
}

export function ChatScreen({ bot, onBack, onOpenChat, onProfile, onComputer, split = false }: {
  bot: Bot;
  onBack: () => void;
  onOpenChat: (botId: string) => void;
  onProfile: () => void;
  onComputer: (onlyToLook: boolean) => void;
  split?: boolean;
}) {
  const { state } = useStore();
  useOwnerRecord(bot);
  const using = useComputerInUse(bot);
  const name = bot.name;
  const conversations = botConversations(bot);
  const crumb = conversations.length > 1 ? conversationLabel(conversations.find((entry) => entry.current) ?? { main: true, title: "" }) : null;
  const [switching, setSwitching] = useState(false);
  const pillAnchor = useRef<HTMLDivElement>(null);
  const crumbButton = useRef<HTMLButtonElement>(null);
  const closeSwitcher = useCallback((restoreFocus: boolean) => {
    setSwitching(false);
    if (restoreFocus) crumbButton.current?.focus();
  }, []);
  const live = Boolean(bot && (bot.busy || state.computerControl[bot.id]?.held));
  const link = useLiveConnection();
  const callTakesItsPlace = useShownCall() !== null;
  const linkNotice = useSteadyNotice(link.notice === "reconnecting" || callTakesItsPlace ? null : link.notice);
  const chatRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chat = chatRef.current;
    if (!chat) return;
    const stopTimes = installMessageTimes(chat);
    const stopReply = installSwipeReply(chat);
    return () => { stopTimes(); stopReply(); };
  }, []);
  return (
    <div ref={chatRef} data-mobile-chat className="relative flex h-full flex-col">
      <OnBotDevice of={bot}><ChatView bot={bot} onComputer={() => onComputer(true)} /></OnBotDevice>
      <div aria-hidden className="m-edge-top z-[29] h-[calc(var(--m-safe-top)+16px)]" />
      <nav
        aria-label={t("mobile.chat.nav", { name })}
        data-glass-nav=""
        className="pointer-events-none absolute inset-x-0 top-0 z-30 grid grid-cols-[minmax(44px,1fr)_minmax(0,auto)_minmax(96px,1fr)] items-center gap-2 px-4 pt-[var(--m-safe-top)]"
      >
        {split ? <span aria-hidden /> : (
          <RoundButton floating glass data-glass="back" label={t("mobile.chat.back")} onClick={onBack} className="pointer-events-auto">
            <BackGlyph size={22} strokeWidth={2} />
          </RoundButton>
        )}
        <div ref={pillAnchor} className="relative flex min-w-0 justify-center">
          {crumb ? (
            <div data-glass="title" data-phone-crumb-pill="" className="m-glass pointer-events-auto flex h-11 min-w-0 max-w-[calc(100vw-136px)] items-center rounded-full text-ink">
              <OpenProfile bot={bot} onOpen={onProfile} />
              <ChevronRight size={10} aria-hidden="true" className="ml-1 shrink-0 text-ink/[0.56]" />
              <Pressable
                ref={crumbButton}
                data-chathead-crumb=""
                onClick={() => setSwitching((value) => !value)}
                aria-label={t("chat.conversations.switch", { name: crumb })}
                aria-haspopup="menu"
                aria-expanded={switching}
                className="mobile-press flex h-full min-w-0 items-center rounded-full pl-0.5 pr-2.5 text-left"
              >
                <span data-chathead-conversation="" dir="auto" className="min-w-0 truncate text-lead font-medium text-ink-secondary">{crumb}</span>
              </Pressable>
            </div>
          ) : (
            <OpenProfile bot={bot} onOpen={onProfile} alone />
          )}
          {crumb && <ConversationSwitcher bot={bot} open={switching} onClose={closeSwitcher} anchor={pillAnchor} />}
          <ConnectionPill notice={linkNotice} trying={link.trying} onRetry={link.retry} testId="mobile-chat-cloud-status" className="absolute top-[calc(100%+8px)] h-8 px-3" />
        </div>
        <div className="flex justify-end gap-2">
          <PhoneChatMenu bot={bot} />
          <RoundButton floating glass data-glass="right" label={live ? `${t("mobile.chat.computer")}, ${t("place.live")}` : t("mobile.chat.computer")} onClick={() => onComputer(Boolean(using))} className="pointer-events-auto">
            <Monitor size={19} strokeWidth={1.8} />
            {live && <span aria-hidden data-glass-live="" className="absolute right-2.5 top-2.5 size-2 rounded-full bg-success" />}
          </RoundButton>
        </div>
      </nav>
      <OnBotDevice of={bot}><PhoneCallInChat bot={bot} onOpenChat={onOpenChat} /></OnBotDevice>
    </div>
  );
}
