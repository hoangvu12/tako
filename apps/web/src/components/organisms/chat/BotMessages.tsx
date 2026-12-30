import { useMemo } from "react";
import { BotAvatar } from "@/components/atoms/Avatar";
import { AttachmentGallery } from "@/components/organisms/attachments/AttachmentGallery";
import { splitMessageAttachments } from "@/components/organisms/attachments/message-files";
import { splitTranscriptAttachments } from "@/lib/composer-attachments";
import type { NamedBot } from "@/lib/event-of";
import { formatTime } from "@/lib/format-time";
import { t } from "@/lib/i18n";
import { peerLine, threadMail } from "@/lib/peer-message";
import type { Bot, Message } from "@/state/store";
import { useChatRows } from "./chat-rows-context";
import { ChatMarkdown } from "./ChatMarkdown";

function writtenBy(message: Message, self: NamedBot): { from: NamedBot; text: string } {
  if (message.toBot) return { from: self, text: message.toBot.text };
  if (message.role === "bot") return { from: { botId: message.from?.botId, name: message.from?.name ?? "" }, text: message.text ?? "" };
  const written = threadMail(message) ?? peerLine(message);
  return { from: { botId: written?.botId, name: written?.name ?? "" }, text: written?.body ?? message.text ?? "" };
}

function whyItStands({ toBot }: Message, bots: readonly Bot[]): string | undefined {
  if (!toBot) return undefined;
  const reader = bots.find(({ id }) => id === toBot.to.botId), device = reader?.deviceOffline ? reader.device?.name : undefined;
  if (!device || (toBot.state !== "waiting" && toBot.state !== "working")) return toBot.why;
  return toBot.threadId ? t("otherDevice.offline.row", { device }) : t("chat.line.goesOutWhenOn", { device });
}

function BotMessage({ message }: { message: Message }) {
  const { botId, botName, bots, threadId } = useChatRows();
  const { from, text } = writtenBy(message, { botId, name: botName });
  const said = useMemo(() => splitTranscriptAttachments(text), [text]);
  const sent = useMemo(() => splitMessageAttachments(message.attachments), [message.attachments]);
  const bot = bots.find((one) => one.id === from.botId) ?? { name: from.name, color: "blue" as const };
  const why = whyItStands(message, bots);
  const pictures = [...sent.pictures, ...said.images], files = [...sent.files, ...said.files];
  return (
    <div data-mid={message.id} className="contents">
      <article className="flex min-w-0 gap-2.5">
        <span className="shrink-0"><BotAvatar bot={bot} state="idle" size={20} animated={false} label="" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2 text-label leading-[18px]">
            <span dir="auto" className="min-w-0 truncate font-medium text-ink">{bot.name}</span>
            <time className="shrink-0 text-small text-ink-tertiary">{formatTime(message.at)}</time>
          </div>
          {said.display.trim() && <div dir="auto" data-bot-message="" className="mt-px select-text text-body leading-5 text-ink/85 [overflow-wrap:anywhere]"><ChatMarkdown text={said.display} message={{ threadId, messageId: message.id }} /></div>}
          {(pictures.length > 0 || files.length > 0) && <AttachmentGallery className="mt-1.5" media={message.media} images={pictures} files={files} message={{ threadId, messageId: message.id }} />}
          {why && <p dir="auto" className="mt-1 text-label text-ink-secondary">{why}</p>}
        </div>
      </article>
    </div>
  );
}

export function BotMessages({ messages }: { messages: readonly Message[] }) {
  return (
    <div className="flex w-full max-w-[600px] flex-col gap-3.5 rounded-tile border border-edge bg-ink/[0.035] px-4 py-3.5">
      {messages.map((message) => <BotMessage key={message.id} message={message} />)}
    </div>
  );
}
