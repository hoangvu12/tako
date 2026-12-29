import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable } from "@/components/atoms/Pressable";
import { AttachmentGallery } from "@/components/organisms/attachments/AttachmentGallery";
import { OwnLinkCard } from "@/components/organisms/found-cards/links/OwnLink";
import { AppMessage } from "@/components/organisms/mini-apps/AppMessage";
import { cn } from "@/lib/cn";
import { splitTranscriptAttachments } from "@/lib/composer-attachments";
import { t } from "@/lib/i18n";
import { noteMediaSizes } from "@/lib/image-cache";
import { withRefPeers } from "@/lib/mention-picks";
import { messengerSpeaker } from "@/lib/messenger-speaker";
import { useOtherDevice } from "@/lib/other-device";
import { phoneApp } from "@/lib/store-app";
import { webhookMessageView } from "@/lib/webhook-message";
import type { Message } from "@/state/store";
import { forwardedAndNote, type Forwarded } from "../../../../../../packages/shared/forwarded";
import { dropSendLaunch, hasSendLaunch } from "./bubble-entrance";
import { BubbleEditor } from "./BubbleEditor";
import { EMOJI_ONLY_TEXT, emojiOnly, SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX, SIMPLE_BUBBLE_TEXT, SIMPLE_USER_BUBBLE } from "./chat-bubble";
import { useChatRows } from "./chat-rows-context";
import { ChatMarkdown } from "./ChatMarkdown";
import { ForwardedFrom } from "./ForwardedFrom";
import { QuickModelNote } from "./ConversationalReply";
import { copyItem, forwardItem, reloadPageItem, useAskedTruncate, useForwarding, usePin, userMessageMenu } from "./message-menu";
import { MessageActions, ReplyAction } from "./MessageActions";
import { landedSince, MessageFrame } from "./MessageFrame";
import { AnsweredMessage, useAnsweredMessage } from "./AnsweredMessage";
import { ReactionChips } from "./Reactions";
import { QuotedText } from "./ReplyQuote";
import { UserLineNote } from "./RichMessageRow";
import { ThreadRefText } from "./ThreadRefs";
import { useBubbleEntrance } from "./use-bubble-entrance";
import { WebhookTask } from "./WebhookTask";
import { ownLinkIn } from "../../../../../../packages/shared/lone-link";

const COLLAPSE_CHARS = 600;
const COLLAPSE_LINES = 8;
const OWN_CARD = "w-full [--chat-bubble-max:420px]";
const FOLD_TOGGLE = "mt-1 text-[13px] text-ink-secondary hover:text-ink pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center";

export interface MessagePartProps {
  message: Message;
  joinAbove?: boolean;
  joinBelow?: boolean;
  pinned: boolean;
  loadsPicturesAtOnce?: boolean;
  replyTarget?: Message;
}

function Folded({ message, words, children, below }: { message: Message; words: string; children: ReactNode; below?: ReactNode }) {
  const { focus } = useChatRows();
  const [expanded, setExpanded] = useState(false);
  const isFolded = !expanded && isLong(words);
  const isSearchedFor = focus?.messageId === message.id && Boolean(focus.matchText);
  useEffect(() => {
    if (isSearchedFor && isFolded) setExpanded(true);
  }, [isSearchedFor, isFolded, focus?.nonce]);
  return (
    <>
      {words && (
        <div className={cn("chat-text", isFolded && "max-h-40 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]")}>
          {children}
        </div>
      )}
      {below}
      {(isFolded || expanded) && (
        <Pressable onClick={() => setExpanded(!expanded)} className={FOLD_TOGGLE}>
          {t(expanded ? "chat.showLess" : "chat.showFull")}
        </Pressable>
      )}
    </>
  );
}

function PersonWords({ message, words, below }: { message: Message; words: string; below?: ReactNode }) {
  const { mentionPeers } = useChatRows();
  return (
    <Folded message={message} words={words} below={below}>
      <QuotedText text={words} render={(rest) => <ThreadRefText text={rest} peers={withRefPeers(mentionPeers, message.refs)} />} />
    </Folded>
  );
}

function ForwardedWords({ message, forwarded, words, hasNote }: { message: Message; forwarded: Forwarded; words: string; hasNote: boolean }) {
  const { threadId, mentionPeers, mentionPerson } = useChatRows();
  return (
    <div data-forwarded-words="" className={cn("-mx-2 -mt-[3px] rounded-window bg-[color-mix(in_srgb,currentColor_14%,transparent)] px-2 pb-1.5 pt-1", hasNote ? "mb-1.5" : "-mb-[3px]")}>
      <ForwardedFrom forwarded={forwarded} className="mb-0.5" />
      {forwarded.by === "person"
        ? <PersonWords message={message} words={words} />
        : <Folded message={message} words={words}><div className="whitespace-normal [--chat-card:color-mix(in_srgb,currentColor_10%,transparent)] [--table-head:color-mix(in_srgb,currentColor_10%,transparent)]"><ChatMarkdown text={words} mentionPeers={mentionPeers} mentionPerson={mentionPerson} message={{ threadId, messageId: message.id }} /></div></Folded>}
    </div>
  );
}

const isLong = (words: string) => words.length > COLLAPSE_CHARS || words.split("\n").length > COLLAPSE_LINES;

const PersonActions = memo(function PersonActions({ message, words, pinned, canEdit }: { message: Message; words: string; pinned: boolean; canEdit: boolean }) {
  const { botId, threadId, canReact, dispatch, onStartEdit, onReply } = useChatRows();
  const offline = useOtherDevice()?.offline;
  const canTakeBack = canReact && message.kind === "text" && message.parentId && !message.id.startsWith("optimistic-") && !messengerSpeaker(message);
  const truncate = useAskedTruncate(canTakeBack ? () => dispatch({ type: "truncateFrom", botId, threadId, messageId: message.id }) : undefined);
  const pin = usePin(message.id, pinned);
  const onForward = useForwarding(message);
  return (
    <MessageActions
      side="user"
      at={message.at}
      menu={[
        ...copyItem(forwardedAndNote({ ...message, text: words })),
        ...(messengerSpeaker(message) ? [] : forwardItem(onForward)),
        ...reloadPageItem(message),
        ...userMessageMenu({ onEdit: canEdit && !offline ? () => onStartEdit(message.id) : undefined, onTruncate: truncate, pin }),
      ]}
    >
      <ReplyAction own onReply={() => onReply(message)} />
    </MessageActions>
  );
});

export function PersonMessage({ message, joinAbove = false, pinned, loadsPicturesAtOnce = false, replyTarget, editing = false }: MessagePartProps & { editing?: boolean }) {
  const { botId, threadId, botName, bots, mentionPeers, mentionPerson, bubbleStyle, canReact, openedAt, onCancelEdit, onSubmitEdit } = useChatRows();
  const answered = useAnsweredMessage(threadId, message, replyTarget);
  const onForward = useForwarding(message);
  const text = message.text ?? "";
  const speaker = messengerSpeaker(message);
  const webhook = webhookMessageView(text);
  const attached = useMemo(() => splitTranscriptAttachments(text), [text]);
  const words = webhook?.task ?? attached.display;
  const { forwarded } = message;
  const hasNote = Boolean(words.trim());
  const page = forwarded && message.app;
  const passedLink = useMemo(() => forwarded?.by === "person" ? ownLinkIn(forwarded.text ?? "") : null, [forwarded?.by, forwarded?.text]);
  const passedCard = passedLink && !passedLink.wordsBeside ? passedLink.url : undefined;
  const passedWords = passedCard ? undefined : forwarded?.text;
  const hasFiles = !webhook && (attached.images.length + attached.files.length > 0 || Boolean(page) || Boolean(passedCard));
  const hasWords = hasNote || Boolean(passedWords);
  const filesStandAbove = hasFiles && hasWords;
  const filesAlone = hasFiles && !hasWords && !answered;
  const link = useMemo(() => webhook ? null : ownLinkIn(words), [Boolean(webhook), words]);
  const linkAlone = link && !link.wordsBeside && !answered && !message.quickModel && !passedWords ? link : null;
  const cardBelow = link ? (linkAlone ? null : link) : passedCard ? null : passedLink;
  const source = { threadId, messageId: message.id };

  const isFresh = landedSince(message, openedAt);
  const { bubble, entrance } = useBubbleEntrance(() => {
    if (!isFresh) return null;
    const fliesFromTheComposer = !webhook && Boolean(words.trim()) && (phoneApp() || (!hasFiles && !emojiOnly(words)));
    return fliesFromTheComposer && hasSendLaunch(message.sendId) ? "send" : dropSendLaunch(message.sendId);
  }, message.sendId);
  noteMediaSizes(message.media);

  if (editing && !webhook && !hasFiles && !forwarded) {
    return (
      <div className="flex w-full justify-end">
        <BubbleEditor initial={text} bubbleStyle={bubbleStyle} onCancel={onCancelEdit} onSubmit={(edited) => onSubmitEdit(message.id, edited)} />
      </div>
    );
  }

  const files = (className?: string) => (
    <>
      {page && <div className={cn("w-[560px] max-w-full", className)}><AppMessage botId={botId} maker={forwarded.from} threadId={threadId} message={message} onForward={onForward} /></div>}
      {passedCard && <div className={cn(OWN_CARD, filesStandAbove && SIMPLE_BUBBLE_MAX, className)}><OwnLinkCard url={passedCard} /></div>}
      <AttachmentGallery media={message.media} images={attached.images} files={attached.files} message={source} eager={loadsPicturesAtOnce} align="end" className={className} />
    </>
  );
  const isBigEmoji = !webhook && !answered && !hasFiles && !forwarded && !isLong(words) && emojiOnly(words);
  const ownStyle = speaker ? undefined : bubbleStyle;
  const reactionsFloat = Boolean(message.reactions?.length && !filesAlone && !webhook);
  return (
    <MessageFrame
      message={message}
      side="end"
      isFresh={isFresh}
      entrance={entrance}
      joinsAbove={joinAbove}
      leavesRoomForReactions={reactionsFloat}
      above={
        <>
          {speaker && <div className="mb-0.5 px-1 text-[12px] font-medium text-ink-secondary">{speaker}</div>}
          {forwarded && !passedWords && <ForwardedFrom forwarded={forwarded} className="mb-1 px-1 text-ink-secondary" />}
          {filesStandAbove && files("mb-1")}
        </>
      }
      bubble={
        <>
          <PersonActions message={message} words={words} pinned={pinned} canEdit={!speaker && message.kind === "text" && !webhook && !hasFiles && !forwarded && !message.id.startsWith("optimistic-")} />
          <div
            ref={bubble}
            data-chat-bubble="simple"
            className={cn(
              linkAlone || (passedCard && filesAlone) ? OWN_CARD : "w-fit", SIMPLE_BUBBLE_MAX,
              isBigEmoji ? EMOJI_ONLY_TEXT
                : webhook ? cn("overflow-hidden rounded-card border border-accent/25 bg-card text-ink", SIMPLE_BUBBLE_TEXT)
                : filesAlone || linkAlone ? cn("text-ink", SIMPLE_BUBBLE_TEXT)
                : cn("whitespace-pre-wrap [overflow-wrap:anywhere] text-ink", SIMPLE_USER_BUBBLE, ownStyle && "user-bubble-colored antialiased"),
            )}
            data-emoji-only={isBigEmoji ? "" : undefined}
            data-bubble-group={filesAlone || linkAlone ? "" : undefined}
            data-sending={message.id.startsWith("optimistic-") ? t("chat.sending") : undefined}
            style={!webhook && !filesAlone && !linkAlone && !isBigEmoji ? ownStyle : undefined}
            data-reacted={reactionsFloat ? "" : undefined}
          >
            <AnsweredMessage answered={answered} threadId={threadId} fallbackName={botName} isFarBack={!replyTarget} />
            {webhook ? <WebhookTask view={webhook} /> : linkAlone ? <OwnLinkCard url={linkAlone.url} /> : (
              <>
                {!filesStandAbove && files(words ? undefined : "mb-0")}
                {forwarded && passedWords && <ForwardedWords message={message} forwarded={forwarded} words={cardBelow === passedLink && passedLink ? passedLink.wordsBeside : passedWords} hasNote={hasNote} />}
                <PersonWords message={message} words={link ? link.wordsBeside : words} below={<>
                  {message.quickModel && <QuickModelNote model={message.quickModel} />}
                  <UserLineNote message={message} />
                </>} />
              </>
            )}
            {reactionsFloat && <ReactionChips float threadId={threadId} message={message} bots={bots} align="end" canReact={canReact} />}
          </div>
        </>
      }
      below={cardBelow && <div data-chat-bubble="simple" data-bubble-group="" className={cn(OWN_CARD, SIMPLE_BUBBLE_MAX, "mt-1")}><OwnLinkCard url={cardBelow.url} /></div>}
      after={
        <>
          {!reactionsFloat && <ReactionChips threadId={threadId} message={message} bots={bots} align="end" canReact={canReact} />}
          {message.quickReply && (
            <div data-chat-bubble="simple" data-quotable="" className={cn("mt-1 w-fit self-start", SIMPLE_BUBBLE_MAX, SIMPLE_BOT_BUBBLE)}>
              <ChatMarkdown text={message.quickReply} mentionPeers={mentionPeers} mentionPerson={mentionPerson} message={source} />
            </div>
          )}
        </>
      }
    />
  );
}
