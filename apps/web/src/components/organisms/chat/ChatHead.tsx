import { memo, type CSSProperties } from "react";
import { GlassBar } from "@/components/molecules/GlassScrollFrame";
import { useCaptionChrome } from "@/components/organisms/app-frame/DesktopCapabilities";
import { FrameReadout } from "@/components/organisms/app-frame/FrameMeter";
import { LiveConnectionStrip } from "@/components/organisms/app-frame/LiveConnectionStrip";
import { UsageAlert } from "@/components/organisms/usage/EngineUsage";
import { CallElsewhere, CallInName } from "@/components/organisms/voice/call/places";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { usePhoneLayout } from "@/lib/use-media-query";
import type { Bot, Message } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";
import { useRedrawInANewLanguage } from "./chat-language";
import { ChatFindBar } from "./ChatFindBar";
import { ChatHeadPill, HEAD_COLUMNS } from "./ChatHeadPill";
import { ChatMoreMenu } from "./ChatMoreMenu";
import { PinnedBanner } from "./ChatPinnedBanner";
import { ParentThreadShortcut } from "./ChildThreads";
import { useOpenBot } from "./open-bot-context";

interface ChatHeadProps {
  bot: Bot;
  pinned: Message | undefined;
  bubbleStyle?: CSSProperties;
  besideTheChat: boolean;
  onCloseFind?: () => void;
}

const sameBesidesMessages = (before: Bot, after: Bot) => Object.is(before, after) || [...new Set([...Object.keys(before), ...Object.keys(after)])]
  .every((key) => key === "messages" || key === "activeLeafId" || Object.is(before[key as keyof Bot], after[key as keyof Bot]));

const showsTheSame = ({ bot: before, ...drawn }: ChatHeadProps, { bot: after, ...next }: ChatHeadProps) => sameBesidesMessages(before, after)
  && drawn.pinned === next.pinned && drawn.bubbleStyle === next.bubbleStyle && drawn.besideTheChat === next.besideTheChat && drawn.onCloseFind === next.onCloseFind;

export const ChatHead = memo(function ChatHead({ bot, pinned, bubbleStyle, besideTheChat, onCloseFind }: ChatHeadProps) {
  useRedrawInANewLanguage();
  const { dispatch } = useStoreRef();
  const { id: botId, threadId } = bot;
  return (
    <GlassBar edge="top" fade className="z-[25]">
      {!besideTheChat && <HeadRow bot={bot} bubbleStyle={bubbleStyle} />}
      {onCloseFind && <ChatFindBar threadId={threadId} onClose={onCloseFind} />}
      <PinnedBanner
        key={threadId}
        botName={bot.name}
        pinned={pinned}
        onJump={(messageId) => dispatch({ type: "focusMessage", threadId, messageId })}
        onUnpin={bot.deviceOffline ? undefined : () => dispatch({ type: "updateTask", botId, threadId, patch: { pinnedMessageId: "" } })}
      />
      {!besideTheChat && !phoneApp() && (
        <div className="pointer-events-none relative h-0">
          <div className="absolute inset-x-4 top-1 flex justify-center"><ConnectionLost /></div>
        </div>
      )}
    </GlassBar>
  );
}, showsTheSame);

function HeadRow({ bot, bubbleStyle }: { bot: Bot; bubbleStyle?: CSSProperties }) {
  const { dragProps, noDragStyle } = useCaptionChrome();
  const phone = usePhoneLayout();
  const motion = useStorePart((state) => state.mascotMotion?.botId === bot.id ? state.mascotMotion : null);
  const name = <ChatHeadPill bot={bot} avatar={{ state: "idle", motion: motion?.kind ?? "none", motionKey: motion?.nonce ?? 0, animated: false }} />;
  return (
    <div {...dragProps} className="@container/chathead px-5 pt-2.5 pb-2.5 max-md:pl-[var(--narrow-lead,3.5rem)] max-md:pr-3">
      <div data-chathead-row className={cn("relative items-center justify-between", phone ? "flex gap-2" : HEAD_COLUMNS)}>
        <FrameReadout />
        <div data-chathead-identity className={cn("flex min-w-0 items-center gap-2", phone ? "flex-1 justify-center" : "col-start-2 justify-self-center")} style={noDragStyle}>
          {phoneApp() ? name : <CallInName bot={bot} bubbleStyle={bubbleStyle}>{name}</CallInName>}
          <ParentThreadShortcut bot={bot} />
          <span role="status" className="sr-only" data-chathead-status>{bot.busy ? t("sidebar.preview.working") : ""}</span>
        </div>
        <div data-chathead-controls className={cn("mr-[calc(max(var(--caption-room,0px),0.75rem)-0.75rem)] flex shrink-0 items-center gap-2", !phone && "col-start-3 justify-self-end")}>
          {phone && <UsageAlert engine={bot.modelSelection?.instanceId} />}
          {!phoneApp() && <CallElsewhere bot={bot} />}
          {phone && <OpenBotMoreMenu />}
        </div>
      </div>
    </div>
  );
}

function OpenBotMoreMenu() {
  return <ChatMoreMenu bot={useOpenBot()} phoneHeader />;
}

function ConnectionLost() {
  const connected = useStorePart((state) => state.connected);
  const hydrated = useStorePart((state) => state.hydrated === true);
  return <LiveConnectionStrip connected={connected} hydrated={hydrated} />;
}
