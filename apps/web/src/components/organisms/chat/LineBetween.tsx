import { memo, useMemo, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { RefreshCw } from "@/icons";
import { cn } from "@/lib/cn";
import { eventOf, type LinePlace } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { threadMail } from "@/lib/peer-message";
import type { Message } from "@/state/store";
import { TextButton } from "@/components/atoms/TextButton";
import { openBotSettings } from "@/components/organisms/bot-panel/panel-link";
import { ConnectAiDialog } from "@/components/organisms/onboarding/ConnectAi";
import { BotMessages } from "./BotMessages";
import { SIMPLE_BOT_BUBBLE } from "./chat-bubble";
import { useChatRows } from "./chat-rows-context";
import { ChatMarkdown } from "./ChatMarkdown";
import { EventRow } from "./EventRow";
import { TextMessage } from "./TextMessage";

function wordsBehind(message: Message, place: LinePlace): string {
  if (message.compacted) return message.compacted.summary?.trim() ?? "";
  return threadMail(message, place)?.body ?? "";
}

function MessageBehind({ message, place, pinned }: { message: Message; place: LinePlace; pinned: boolean }) {
  const words = wordsBehind(message, place);
  const said = useMemo(() => ({ ...message, text: words }), [message, words]);
  if (!message.compacted) return <TextMessage message={said} pinned={pinned} isUnderItsLine />;
  return (
    <div data-chat-bubble="simple" className={cn(SIMPLE_BOT_BUBBLE, "max-w-full self-start text-start [overflow-wrap:anywhere]")}>
      <div className="chat-text"><ChatMarkdown text={words} /></div>
    </div>
  );
}

export const LineBetween = memo(function LineBetween({ message, place, pinned, forceOpen = false, onRetry }: { message: Message; place: LinePlace; pinned: boolean; forceOpen?: boolean; onRetry?: () => void }) {
  const { botId, locale, dispatch } = useChatRows();
  const line = useMemo(() => eventOf(message, place), [message, place, locale]);
  if (!line) return null;
  const beside = line.pickModel ? <TextButton size="small" onClick={() => openBotSettings(dispatch, "model", { botId: message.from?.botId ?? botId })}>{t("chat.refused.pickModel")}</TextButton>
    : line.signIn ? <SignInBeside />
    : onRetry ? <TextButton size="small" onClick={onRetry}><span className="flex items-center gap-1"><RefreshCw size={12} aria-hidden="true" /> {t("common.tryAgain")}</span></TextButton>
    : undefined;
  return (
    <EventRow line={line} botId={botId} beside={beside} forceOpen={forceOpen} data-line-of={message.id}
      behind={line.opens?.kind !== "message" ? undefined : line.icon?.kind === "bot" ? <BotMessages messages={[message]} /> : <MessageBehind message={message} place={place} pinned={pinned} />} />
  );
});

function SignInBeside() {
  const [connecting, setConnecting] = useState(false);
  return (
    <>
      <TextButton size="small" onClick={() => setConnecting(true)}>{t("chat.notice.signIn")}</TextButton>
      <WindowPresence>{connecting && <ConnectAiDialog key="connect-ai" tested={null} onClose={() => setConnecting(false)} />}</WindowPresence>
    </>
  );
}
