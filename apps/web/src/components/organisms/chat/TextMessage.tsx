import type { ComponentProps } from "react";
import { peerLine } from "@/lib/peer-message";
import { BotReply } from "./BotReply";
import { PersonMessage } from "./PersonMessage";

export function TextMessage({ editing, ...props }: ComponentProps<typeof BotReply> & { editing?: boolean }) {
  const { message, joinAbove, pinned, loadsPicturesAtOnce, replyTarget } = props;
  const isFromThePerson = message.role === "user" && !peerLine(message);
  return isFromThePerson
    ? <PersonMessage message={message} joinAbove={joinAbove} pinned={pinned} loadsPicturesAtOnce={loadsPicturesAtOnce} replyTarget={replyTarget} editing={editing} />
    : <BotReply {...props} />;
}
