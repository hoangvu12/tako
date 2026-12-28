import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { Loader2 } from "@/icons";
import { botDms } from "@/lib/bot-dms";
import { cn } from "@/lib/cn";
import { splitTranscriptAttachments } from "@/lib/composer-attachments";
import { isSaid, type DmRow } from "@/lib/dm-rows";
import { endedJobLine, eventOf, settledCardLine, type DmPlace, type EventLine } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { peerLine } from "@/lib/peer-message";
import { isQuestionCard } from "@/lib/question-card";
import { taskTitles } from "@/lib/task-titles";
import { localDay } from "@/lib/transcript-derivations";
import { useStore, type Bot, type Message } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { ASK_SECONDARY_BUTTON } from "@/components/organisms/message-cards/AskCard";
import { AttachmentGallery } from "@/components/organisms/attachments/AttachmentGallery";
import { collectMessageFiles, splitMessageAttachments } from "@/components/organisms/attachments/message-files";
import { BotAvatar } from "@/components/atoms/Avatar";
import { needsStamp, SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX, SIMPLE_USER_BUBBLE } from "./chat-bubble";
import { ChatMarkdown } from "./ChatMarkdown";
import { DaySeparator } from "@/components/organisms/chat/DaySeparator";
import { DocumentCard } from "@/components/organisms/documents/DocumentCard";
import { EventRow } from "./EventRow";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { openApproval } from "@/components/organisms/message-cards/PendingApproval";
import { OpenApproval } from "@/components/organisms/message-cards/OpenApproval";
import { QuestionCard } from "@/components/organisms/message-cards/QuestionCard";
import { useDmRows } from "./use-dm-rows";
import { TextButton } from "@/components/atoms/TextButton";

type Face = Pick<Bot, "name" | "color"> & Partial<Bot>;

function useFace(botId: string): Face {
  const { state } = useStore();
  const known = state.bots.find((bot) => bot.id === botId);
  if (known) return known;
  for (const bot of state.bots) for (const task of bot.tasks ?? []) if (task.openedBy?.botId === botId) return { name: task.openedBy.name, color: "blue" };
  return { name: "", color: "blue" };
}

function Portrait({ botId, size }: { botId: string; size: number }) {
  return <BotAvatar bot={useFace(botId)} state="idle" size={size} animated={false} />;
}

export function DmFaces({ botId, withBotId, size }: { botId: string; withBotId: string; size: number }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center">
      <Portrait botId={botId} size={size} />
      <span className="-ms-1.5 flex"><Portrait botId={withBotId} size={size} /></span>
    </span>
  );
}

type Speaker = { kind: "person" } | { kind: "bot"; botId?: string; name: string };

function speakerOf({ message, botId }: DmRow, nameOf: (botId: string) => string): Speaker {
  if (message.role === "bot") return { kind: "bot", botId, name: nameOf(botId) };
  const peer = peerLine(message);
  return peer ? { kind: "bot", botId: peer.botId, name: peer.name } : { kind: "person" };
}

const sameSpeaker = (one: Speaker, other: Speaker): boolean =>
  one.kind === "person" ? other.kind === "person" : other.kind === "bot" && (one.botId ? one.botId === other.botId : one.name === other.name);

function SpeakerName({ speaker }: { speaker: Speaker }) {
  const { state } = useStore();
  const face = speaker.kind === "bot" ? state.bots.find((bot) => bot.id === speaker.botId) ?? { name: speaker.name, color: "blue" as const } : null;
  return (
    <div className="flex min-w-0 max-w-full items-center gap-1.5 ps-1 text-small text-ink-secondary">
      {face && <BotAvatar bot={face} state="idle" size={16} animated={false} />}
      <span dir="auto" className="min-w-0 truncate">{speaker.kind === "bot" ? speaker.name : t("chat.you")}</span>
    </div>
  );
}

function Said({ row, mine }: { row: DmRow; mine: boolean }) {
  const { message, threadId } = row;
  const written = useMemo(() => (message.role === "user" ? splitTranscriptAttachments(peerLine(message)?.body ?? message.text ?? "") : null), [message]);
  const text = written ? written.display : message.text ?? "";
  const attached = useMemo(() => splitMessageAttachments(message.attachments), [message.attachments]);
  const pictures = [...attached.pictures, ...(written?.images ?? [])];
  const files = useMemo(() => [...attached.files, ...(written ? written.files : collectMessageFiles(text, [...attached.images, ...attached.files.map((file) => file.path)]))], [attached, written, text]);
  return (
    <>
      {text.trim() && (
        <div dir="auto" data-chat-bubble="simple" className={cn("chat-text w-fit [overflow-wrap:anywhere]", SIMPLE_BUBBLE_MAX, mine ? cn(SIMPLE_USER_BUBBLE, "whitespace-pre-wrap") : SIMPLE_BOT_BUBBLE)}>
          {mine ? text : <ChatMarkdown text={text} message={{ threadId, messageId: message.id }} />}
        </div>
      )}
      {(pictures.length > 0 || files.length > 0) && (
        <AttachmentGallery media={message.media} images={pictures} files={files} message={{ threadId, messageId: message.id }} align={mine ? "end" : "start"} />
      )}
    </>
  );
}

function OpenCard({ row, asker }: { row: DmRow; asker: Bot | undefined }) {
  const { message, threadId } = row;
  const card = message.card;
  if (!card) return null;
  const open = isQuestionCard(card)
    ? <div className="w-full"><QuestionCard threadId={threadId} asker={asker} message={message} /></div>
    : openApproval(message) ? <OpenApproval message={message} threadId={threadId} bot={asker} name={asker?.name ?? ""} askerNamedAbove tag="dm" /> : null;
  return open && asker ? <OnBotDevice of={asker}>{open}</OnBotDevice> : open;
}

type Drawn = { speaker: Speaker | null; body: ReactNode };

function Rows({ rows, flashed }: { rows: readonly DmRow[]; flashed: string | undefined }) {
  const { state } = useStore();
  const today = localDay(Date.now());
  const titleOf = useMemo(() => taskTitles(state.bots), [state.bots]);
  const nameOf = (botId: string) => state.bots.find((bot) => bot.id === botId)?.name ?? "";
  const cardOf = (row: DmRow): Drawn | null => {
    const { message, botId } = row, card = message.card;
    if (!card) return null;
    const asker = state.bots.find((bot) => bot.id === botId), name = asker?.name ?? "";
    const settled = settledCardLine(card, { botId, name });
    if (settled) return { speaker: null, body: <EventRow line={settled} botId={botId} data-line-of={message.id} /> };
    return card.requestId ? { speaker: { kind: "bot", botId, name }, body: <OpenCard row={row} asker={asker} /> } : null;
  };
  const endedUnder = useMemo(() => {
    const jobs = new Map(state.bots.flatMap((bot) => bot.messages).flatMap((message) => message.botJob ? [[message.botJob.id, message.botJob] as const] : []));
    const lastOf = new Map(rows.flatMap((row) => row.message.jobPart ? [[row.message.jobPart.id, row] as const] : []));
    const under = new Map<string, EventLine>();
    for (const [jobId, { message, botId }] of lastOf) {
      const job = jobs.get(jobId), ended = job && endedJobLine(job, { botId, name: state.bots.find((bot) => bot.id === botId)?.name ?? "" });
      if (ended) under.set(message.id, ended);
    }
    return under;
  }, [rows, state.bots]);
  let above: { message: Message; speaker: Speaker | null } | undefined;
  return rows.map((row) => {
    const { message, botId } = row;
    const ended = endedUnder.get(message.id);
    const endedRow = ended && <EventRow key={`ended:${message.id}`} line={ended} botId={botId} data-job-ended={message.jobPart?.id} />;
    if (message.forModel) return endedRow ?? null;
    const line = message.kind === "options" ? null : eventOf(message, { botId, titleOf });
    const said = (): Drawn => {
      const speaker = speakerOf(row, nameOf);
      return { speaker, body: message.document ? <DocumentCard message={message} threadId={row.threadId} /> : <Said row={row} mine={speaker.kind === "person"} /> };
    };
    const drawn: Drawn | null =
      message.kind === "options" ? cardOf(row)
      : message.document ? said()
      : line && (line.opens?.kind !== "message" || message.compacted) ? { speaker: null, body: <EventRow line={line} botId={botId} data-line-of={message.id} /> }
      : isSaid(message) ? said()
      : null;
    if (!drawn) return endedRow ?? null;
    const { speaker } = drawn;
    const stamp = needsStamp(above?.message, message);
    const named = Boolean(speaker) && (stamp || !above?.speaker || !sameSpeaker(above.speaker, speaker!));
    const prev = above?.message;
    above = { message, speaker: endedRow ? null : speaker };
    return (
      <Fragment key={message.id}>
      <div data-mid={message.id} data-dm-flash={message.id === flashed ? "" : undefined} className="flex min-w-0 flex-col rounded-card data-[dm-flash]:bg-ink/[0.06] motion-safe:transition-[background-color] motion-safe:duration-700">
        {stamp && <DaySeparator at={message.at} today={today} prev={prev} next={message} />}
        {speaker ? (
          <div data-dm-said={speaker.kind} className={cn("flex min-w-0 flex-col gap-1", speaker.kind === "person" ? "items-end" : "items-start", named && "pt-2")}>
            {named && <SpeakerName speaker={speaker} />}
            {drawn.body}
          </div>
        ) : drawn.body}
      </div>
      {endedRow}
      </Fragment>
    );
  });
}

const AT_BOTTOM_PX = 48;
const FLASH_MS = 1600;

export interface BotDmProps {
  botId: string;
  withBotId: string;
  at?: DmPlace;
  openRequestId?: number;
  onMessage: (botId: string) => void;
}

export function BotDm({ botId, withBotId, at, openRequestId = 0, onMessage }: BotDmProps) {
  const { state } = useStore();
  const threads = useMemo(() => botDms(state.bots, botId).find((dm) => dm.withBot.botId === withBotId)?.threads ?? [], [state.bots, botId, withBotId]);
  const offline = state.bots.filter((bot) => bot.deviceOffline).map((bot) => bot.id).join(",");
  const { view, placed, loading, failed, retry, wantEarlier } = useDmRows(threads, at, `${state.connected}:${offline}`);

  const scroller = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const kept = useRef<{ first: string | undefined; height: number; atBottom: boolean }>({ first: undefined, height: 0, atBottom: true });
  const landed = useRef<number | null>(null);
  const [flashed, setFlashed] = useState<string>();
  const placedId = placed?.message.id;
  const firstId = view.rows[0]?.message.id;
  const count = view.rows.length;
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    if (at && placedId && landed.current !== openRequestId) {
      landed.current = openRequestId;
      setFlashed(placedId);
      const row = [...box.querySelectorAll<HTMLElement>("[data-mid]")].find((one) => one.dataset.mid === placedId);
      if (row) scrollWithin(box, row, "center");
    } else if (at && landed.current !== openRequestId) {
      box.scrollTop = box.scrollHeight;
    } else if (kept.current.atBottom) {
      box.scrollTop = box.scrollHeight;
    } else if (kept.current.first !== firstId) {
      box.scrollTop += box.scrollHeight - kept.current.height;
    }
    kept.current = { first: firstId, height: box.scrollHeight, atBottom: box.scrollHeight - box.scrollTop - box.clientHeight < AT_BOTTOM_PX };
  }, [at, openRequestId, placedId, firstId, count]);
  useEffect(() => {
    if (!flashed) return;
    const fade = setTimeout(() => setFlashed(undefined), FLASH_MS);
    return () => clearTimeout(fade);
  }, [flashed, openRequestId]);
  const onScroll = () => {
    const box = scroller.current;
    if (box) kept.current = { ...kept.current, height: box.scrollHeight, atBottom: box.scrollHeight - box.scrollTop - box.clientHeight < AT_BOTTOM_PX };
  };
  useEffect(() => {
    const mark = top.current, root = scroller.current;
    if (!mark || !root || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => wantEarlier(Boolean(entry?.isIntersecting)), { root, rootMargin: "240px 0px 0px 0px" });
    observer.observe(mark);
    return () => observer.disconnect();
  }, [wantEarlier]);

  const awayBots = [...new Set(failed.map((thread) => thread.botId))].flatMap((id) => state.bots.find((bot) => bot.id === id && bot.deviceOffline) ?? []);
  const loadFailed = failed.some((thread) => !awayBots.some((bot) => bot.id === thread.botId));
  return (
    <div data-bot-dm="" className="flex h-full min-h-0 w-full flex-col">
      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]">
        <div className="mx-auto flex min-h-full w-full max-w-(--chat-column,48rem) flex-col justify-end gap-1.5 px-4 pt-4 pb-3">
          <div ref={top} aria-hidden="true" />
          {loading && view.nextThreadToLoad && <p role="status" className="flex justify-center py-2 text-ink-secondary"><Loader2 size={14} aria-label={t("chat.loadingEarlier")} className="animate-spin" /></p>}
          <Rows rows={view.rows} flashed={flashed} />
          {awayBots.map((bot) => (
            <p key={bot.id} role="status" data-dm-away={bot.id} className="py-1 text-center text-small text-ink-secondary">
              {t("dm.halfAway", { name: bot.name, device: bot.device?.name ?? "" })}
            </p>
          ))}
          {loadFailed && (
            <div role="status" data-dm-load-failed="" className="flex flex-wrap items-center justify-center gap-0.5 py-1 text-small text-ink-secondary">
              <span>{t("dm.loadFailed")}</span>
              <TextButton size="small" onClick={retry}>{t("common.tryAgain")}</TextButton>
            </div>
          )}
        </div>
      </div>
      <div data-dm-message="" className="flex shrink-0 flex-wrap items-center justify-center gap-2 px-4 pt-2 pb-[max(12px,var(--m-safe-bottom,0px))]">
        {[botId, withBotId].map((id) => <MessageBot key={id} botId={id} onMessage={onMessage} />)}
      </div>
    </div>
  );
}

function MessageBot({ botId, onMessage }: { botId: string; onMessage: (botId: string) => void }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === botId);
  if (!bot) return null;
  return (
    <Pressable data-dm-message-bot={botId} onClick={() => onMessage(botId)} className={cn(ASK_SECONDARY_BUTTON, "min-w-0 max-w-full ps-2.5")}>
      <BotAvatar bot={bot} state="idle" size={20} animated={false} />
      <span dir="auto" className="min-w-0 truncate">{t("dm.message", { name: bot.name })}</span>
    </Pressable>
  );
}
