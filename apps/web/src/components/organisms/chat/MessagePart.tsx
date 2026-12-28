import { memo, type ComponentProps } from "react";
import { DocumentCard } from "@/components/organisms/documents/DocumentCard";
import { ConnectorCard } from "@/components/organisms/message-cards/ConnectorCard";
import { ScreenFrame } from "@/components/organisms/message-cards/ScreenFrame";
import { SecretRequestCard } from "@/components/organisms/message-cards/SecretRequestCard";
import { SignInRequestCard } from "@/components/organisms/message-cards/SignInRequestCard";
import { RoutineRunRow } from "@/components/organisms/routines/RoutineRunCard";
import { CallRecordRow } from "@/components/organisms/voice/CallRecordRow";
import type { EffectivePlace } from "@/lib/place";
import type { Message } from "@/state/store";
import { useChatRows } from "./chat-rows-context";
import { RichMessageRow, richRowKind } from "./RichMessageRow";
import { TextMessage } from "./TextMessage";
import { ToolStep } from "./WorkSteps";

export const MessagePart = memo(function MessagePart({ place, ...text }: ComponentProps<typeof TextMessage> & { place: EffectivePlace }) {
  const { message } = text;
  switch (richRowKind(message)) {
    case "secret":
    case "signin":
    case "connector":
    case "routine.run":
    case "call":
    case "screen":
    case "widget":
    case "app":
    case "ui":
    case "design":
      return <MessageCard message={message} />;
    case "activity":
      return <ToolStep message={message} place={place} />;
    default:
      return message.document ? <MessageCard message={message} /> : <TextMessage {...text} />;
  }
});

function MessageCard({ message }: { message: Message }) {
  const { botId, botName, botColor, threadId, bubbleStyle, openedAt } = useChatRows();
  const isArriving = message.at > openedAt;
  switch (message.kind) {
    case "secret":
      return <SecretRequestCard botId={botId} threadId={threadId} message={message} />;
    case "signin":
      return <SignInRequestCard botId={botId} botName={botName} color={botColor} threadId={threadId} message={message} />;
    case "connector":
      return <ConnectorCard botId={botId} threadId={threadId} message={message} />;
    case "routine.run":
      return <RoutineRunRow message={message} botId={botId} />;
    case "call":
      return <CallRecordRow message={message} botName={botName} threadId={threadId} bubbleStyle={bubbleStyle} isArriving={isArriving} />;
    case "screen":
      return <ScreenFrame threadId={threadId} message={message} />;
    default:
      return message.document
        ? <DocumentCard message={message} threadId={threadId} />
        : <RichMessageRow botId={botId} botName={botName} threadId={threadId} message={message} isArriving={isArriving} />;
  }
}
