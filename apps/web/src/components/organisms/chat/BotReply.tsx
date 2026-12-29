import { useMemo, type ReactNode } from "react";
import { AttachmentGallery } from "@/components/organisms/attachments/AttachmentGallery";
import { collectMessageFiles, replyAttachmentGroup, splitMessageAttachments } from "@/components/organisms/attachments/message-files";
import { LinkAlone, LINK_ALONE_WIDTH } from "@/components/organisms/found-cards/links/alone";
import { LinkList } from "@/components/organisms/found-cards/links/LinkList";
import { BackupFileCard } from "@/components/organisms/message-cards/BackupFileCard";
import { PullRequestBlock } from "@/components/organisms/message-cards/PullRequestCard";
import { VoiceNoteBubble, type VoiceNoteAttachment } from "@/components/organisms/voice/VoiceNoteBubble";
import { cn } from "@/lib/cn";
import { splitReplyBlocks, type ReplyBlock } from "../../../../../../packages/shared/formatted-reply";
import { t } from "@/lib/i18n";
import { noteMediaSizes } from "@/lib/image-cache";
import { peerLine, peerRequest } from "@/lib/peer-message";
import { usePullRequestCards } from "@/state/server-data/pull-requests";
import { botTextForDisplay } from "../../../../../../packages/shared/system-message-guard.ts";
import { AnsweredMessage, useAnsweredMessage } from "./AnsweredMessage";
import { BotReplyActions } from "./BotReplyActions";
import { EMOJI_ONLY_TEXT, emojiOnly, joinedCorners, SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX, SIMPLE_BUBBLE_TEXT, type BubbleJoin } from "./chat-bubble";
import { useChatRows } from "./chat-rows-context";
import { ChatMarkdown } from "./ChatMarkdown";
import { ConversationalReply, useReplySegments } from "./ConversationalReply";
import { MessageBoundary } from "./MessageBoundary";
import { landedSince, MessageFrame } from "./MessageFrame";
import { PeerLabel } from "./PeerLabel";
import type { MessagePartProps } from "./PersonMessage";
import { ReactionChips } from "./Reactions";
import { ReplyBlocks } from "./ReplyBlocks";
import { useBubbleEntrance } from "./use-bubble-entrance";
import { linkAlone } from "../../../../../../packages/shared/lone-link";

const withoutSendButtons = (text: string) => text.replace(/(?:\n\[[^\]\n]+\](?: \[[^\]\n]+\])*)+\s*$/, "");
const choicesAsWords = (text: string) => text.replace(/^\[[^\]\n]+\](?: · \[[^\]\n]+\])+$/gm, (row) => row.replace(/[[\]]/g, ""));

function PicturesAndFiles({ chips, standsBelowWords = false, children }: { chips: ReactNode; standsBelowWords?: boolean; children: ReactNode }) {
  if (!chips) return children;
  return <div data-media-reactions="" className={cn("relative max-w-full", standsBelowWords && "mt-[26px]")}>{chips}{children}</div>;
}

export function BotReply({ message, joinAbove = false, joinBelow = false, pinned, loadsPicturesAtOnce = false, replyTarget, delivery = null, onRegenerate, isUnderItsLine = false }: MessagePartProps & {
  delivery?: string | null;
  onRegenerate?: () => void;
  isUnderItsLine?: boolean;
}) {
  const { botId, threadId, botName, bots, mentionPeers, mentionPerson, conversational, canReact, openedAt, focus } = useChatRows();
  const answered = useAnsweredMessage(threadId, message, replyTarget);
  const peer = peerLine(message) ?? peerRequest(message, botId);
  const text = botTextForDisplay(peer ? peer.body : message.kind === "widget" ? choicesAsWords(withoutSendButtons(message.text ?? "")) : message.text ?? "");
  const attached = useMemo(() => splitMessageAttachments(message.attachments), [message.attachments]);
  const linkedFiles = useMemo(() => [...attached.files, ...collectMessageFiles(text, [...attached.images, ...attached.files.map((file) => file.path)])], [text, attached]);
  const group = useMemo(() => text.trim() ? replyAttachmentGroup(text, message.attachments) : null, [text, message.attachments]);
  const voiceNotes = useMemo(() => message.attachments?.filter((attachment): attachment is VoiceNoteAttachment => attachment.kind === "audio") ?? [], [message.attachments]);
  const cards = usePullRequestCards(peer ? "" : text, threadId, message.id);
  const reply = useReplySegments(conversational && !peer && !answered && message.kind === "text", text, cards);
  const hasLinkCards = reply.segments.some(({ kind }) => kind === "links");
  const isSplit = reply.segments.length > 1 && !hasLinkCards;
  const blocks = useMemo(() => hasLinkCards ? reply.segments : !peer && !isSplit && text ? splitReplyBlocks(text, cards) : null, [peer, isSplit, hasLinkCards, reply.segments, text, cards]);
  const isLifted = Boolean(blocks?.some((block) => block.kind !== "prose"));
  const { bubble, entrance } = useBubbleEntrance(() => landedSince(message, openedAt) && message.kind === "text" ? "grow" : null);
  noteMediaSizes(message.media);

  const source = { threadId, messageId: message.id };
  const join: BubbleJoin = { above: joinAbove, below: joinBelow };
  const link = linkAlone(message);
  const hasFiles = attached.images.length + linkedFiles.length > 0;
  const filesAlone = Boolean(link) || (!answered && !text.trim() && hasFiles);
  const wordsBesideFiles = !isSplit && !isLifted && Boolean(text.trim()) && (voiceNotes.length > 0 || hasFiles || Boolean(group && group.images.length + group.files.length > 0));
  const isOneBubble = !filesAlone && !isSplit && !isLifted && !wordsBesideFiles;
  const isBigEmoji = !answered && !isSplit && !isLifted && !wordsBesideFiles && emojiOnly(text);

  const reactionsFloat = Boolean(message.reactions?.length && !isSplit && !filesAlone);
  const reactionsOnFiles = reactionsFloat && wordsBesideFiles;
  const reactionsOnBubble = reactionsFloat && !wordsBesideFiles && !isLifted;
  const chips = (float: boolean) => <ReactionChips float={float} threadId={threadId} message={message} bots={bots} align="start" canReact={canReact} />;

  const actions = <BotReplyActions message={message} text={text} isPeer={Boolean(peer)} pinned={pinned} onRegenerate={onRegenerate} />;
  const prose = (block?: ReplyBlock) => (
    <ChatMarkdown text={block?.text ?? text} sourceStart={block?.start} mentionPeers={mentionPeers} mentionPerson={mentionPerson} message={source} delivered={group?.delivered} />
  );
  const drawBlock = (block: ReplyBlock) => block.kind === "pull" ? <PullRequestBlock address={block.pull} message={source} />
    : block.kind === "links" ? <LinkList links={block.links} sentAt={message.at} searchedWords={focus?.messageId === message.id ? focus.matchText : undefined} />
    : prose(block);
  const words = isSplit ? <ConversationalReply join={join} segments={reply.segments} firstNew={reply.firstNew} renderSegment={drawBlock} />
    : isLifted && blocks ? <ReplyBlocks blocks={blocks} join={join} tray={actions} chips={reactionsFloat ? chips : undefined} render={drawBlock} />
    : wordsBesideFiles ? <div data-chat-bubble="simple" className={cn("w-fit max-w-full", SIMPLE_BOT_BUBBLE, joinedCorners(join))}>{prose()}</div>
    : link ? <LinkAlone url={link} sentAt={message.at} />
    : text ? prose() : null;

  return (
    <MessageFrame
      message={message}
      side="start"
      isFresh={landedSince(message, openedAt)}
      entrance={entrance}
      joinsAbove={joinAbove}
      leavesRoomForReactions={reactionsOnBubble || (reactionsOnFiles && !group)}
      above={peer && !isUnderItsLine && <PeerLabel peer={peer} />}
      bubble={
        <>
          <div
            ref={bubble}
            data-chat-bubble="simple"
            className={cn(
              isLifted || cards.size > 0 ? "w-full" : "w-fit",
              !isLifted && SIMPLE_BUBBLE_MAX,
              link && LINK_ALONE_WIDTH,
              isBigEmoji ? EMOJI_ONLY_TEXT
                : isOneBubble ? SIMPLE_BOT_BUBBLE
                : cn("text-ink", SIMPLE_BUBBLE_TEXT, wordsBesideFiles && "flex flex-col items-start gap-1", isLifted && group && "flex flex-col gap-2"),
              isOneBubble && joinedCorners(join),
            )}
            data-emoji-only={isBigEmoji ? "" : undefined}
            data-bubble-group={isOneBubble ? undefined : ""}
            data-quotable=""
            data-reacted={reactionsOnBubble ? "" : undefined}
          >
            <AnsweredMessage answered={answered} threadId={threadId} fallbackName={botName} isFarBack={!replyTarget} />
            <MessageBoundary fallbackText={text || t("chat.generatedImage")}>
              {voiceNotes.length > 0 && (
                <div className="flex flex-col gap-1">
                  {voiceNotes.map((note) => <VoiceNoteBubble key={note.path} attachment={note} />)}
                </div>
              )}
              {!group && (
                <PicturesAndFiles chips={reactionsOnFiles && hasFiles && chips(true)}>
                  <AttachmentGallery media={message.media} images={attached.pictures} files={linkedFiles} message={source} eager={loadsPicturesAtOnce} />
                </PicturesAndFiles>
              )}
              {words}
              {group && (
                <PicturesAndFiles chips={reactionsOnFiles && chips(true)} standsBelowWords>
                  <AttachmentGallery media={message.media} images={group.pictures} files={group.files} message={source} eager={loadsPicturesAtOnce} />
                </PicturesAndFiles>
              )}
              {message.backup && <BackupFileCard threadId={threadId} backup={message.backup} />}
            </MessageBoundary>
            {reactionsOnBubble && chips(true)}
          </div>
          {!isLifted && actions}
        </>
      }
      below={delivery && <div data-chat-app-delivery="" className="mt-1 px-1 text-[11px] text-ink-tertiary">{delivery}</div>}
      after={!reactionsFloat && chips(false)}
    />
  );
}
