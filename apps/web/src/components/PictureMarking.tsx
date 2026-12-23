import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { composeMessage, handoffAttachmentImagePreview, imageAttachmentFromFile, optimisticImageAttachment, releaseAttachmentImagePreview } from "@/lib/composer-attachments";
import { rememberFailedComposerSend } from "@/lib/drafts";
import { useFollowUpDefault } from "@/lib/follow-up";
import { EMPTY_DRAWING, editsOf, isFull, isKept, isNoted, nextColour, notesText, paintedPicture, placeMark, removeMarks, writeNote, type Drawing, type Edit, type Mark, type MarkShape, type NotedMark } from "@/lib/picture-marks";
import { randomUuid } from "@/lib/random-uuid";
import { imeComposing } from "@/lib/send-key";
import type { Size } from "@/mobile/viewers/image-gesture";
import { useStore, type Bot } from "@/state/store";
import { sentFollowUp } from "../../../../packages/shared/follow-up";
import { isExternalImageSource } from "./AttachmentPreview";
import type { ViewerImage } from "./MessageImages";

interface MarkedPicture { drawing: Drawing; sending: boolean }

interface AfterSending { sent: (image: ViewerImage) => void; failed: () => void }

interface ChatPictures {
  pictureOf: (image: ViewerImage) => MarkedPicture;
  draw: (image: ViewerImage, next: (drawing: Drawing) => Drawing) => void;
  send: (image: ViewerImage, natural: Size, after: AfterSending) => Promise<void>;
}

const UNMARKED: MarkedPicture = { drawing: EMPTY_DRAWING, sending: false };
const ChatPicturesContext = createContext<ChatPictures | null>(null);

export function PictureMarking({ bot, canWrite, children }: { bot: Bot; canWrite: boolean; children: ReactNode }) {
  const { state, dispatch } = useStore();
  const preferred = useFollowUpDefault();
  const [pictures, setPictures] = useState<Readonly<Record<string, MarkedPicture>>>({});
  const latest = useRef(pictures);
  const { id: botId, threadId } = bot;
  const running = Boolean(bot.busy);
  const seesPictures = state.instances.find(({ instanceId }) => instanceId === bot.modelSelection.instanceId)?.capabilities?.images === true;

  const change = useCallback((key: string, next: (picture: MarkedPicture) => MarkedPicture) => {
    latest.current = { ...latest.current, [key]: next(latest.current[key] ?? UNMARKED) };
    setPictures(latest.current);
  }, []);

  const send = useCallback(async (image: ViewerImage, natural: Size, key: string, after: AfterSending) => {
    const { drawing, sending } = latest.current[key] ?? UNMARKED;
    const marks = drawing.marks.filter(isKept);
    if (sending || marks.length === 0) return;
    change(key, (picture) => ({ ...picture, sending: true }));
    try {
      const file = await paintedPicture(image, natural, marks);
      const placed = optimisticImageAttachment(file)!;
      const attachment = await imageAttachmentFromFile(file, placed, { threadId }).catch((error: unknown) => {
        releaseAttachmentImagePreview(placed);
        throw error;
      });
      handoffAttachmentImagePreview(attachment!.path, attachment!.previewUrl);
      const notes = notesText(marks);
      const text = composeMessage(notes, [attachment!]);
      const sendId = randomUuid();
      dispatch({
        type: "send", botId, threadId, text, sendId,
        followUp: sentFollowUp({ running, alternate: false, preferred }) ?? undefined,
        onError: () => rememberFailedComposerSend(`bot:${botId}:${threadId}`, { sendId, text: notes, requestText: text, threadId, attachments: [attachment!] }),
      });
      change(key, () => UNMARKED);
      after.sent(image);
    } catch {
      change(key, (picture) => ({ ...picture, sending: false }));
      after.failed();
    }
  }, [botId, threadId, running, preferred, dispatch, change]);

  const chat = useMemo<ChatPictures | null>(() => {
    if (!canWrite || !seesPictures) return null;
    const keyOf = (image: ViewerImage) => `${threadId}:${image.waitingAttachmentId ?? image.path ?? image.src}`;
    return {
      pictureOf: (image) => pictures[keyOf(image)] ?? UNMARKED,
      draw: (image, next) => change(keyOf(image), (picture) => ({ ...picture, drawing: next(picture.drawing) })),
      send: (image, natural, after) => send(image, natural, keyOf(image), after),
    };
  }, [canWrite, seesPictures, threadId, pictures, change, send]);
  return <ChatPicturesContext value={chat}>{children}</ChatPicturesContext>;
}

export type Stroke = MarkShape & { moved: boolean };

interface OpenNote { image: ViewerImage; id: number; before: string }

export interface PictureMarks {
  marks: readonly Mark[];
  edits: readonly Edit[];
  open: NotedMark | null;
  editing: boolean;
  drawing: boolean;
  sending: boolean;
  full: boolean;
  colourOf: (kind: Mark["kind"]) => string;
  stroke: Stroke | null;
  latestStroke: () => Stroke | null;
  setStroke: (stroke: Stroke | null) => void;
  toggleDrawing: () => void;
  place: (shape: MarkShape) => void;
  openNote: (mark: NotedMark) => void;
  write: (note: string) => void;
  closeNote: () => void;
  submitNote: () => void;
  batch: boolean;
  setBatch: (batch: boolean) => void;
  listed: boolean;
  setListed: (listed: boolean) => void;
  remove: (ids: readonly number[]) => void;
  clear: () => void;
  send: () => void;
  takesKey: (event: KeyboardEvent) => boolean;
}

export function usePictureMarks(image: ViewerImage, natural: Size | undefined, after: AfterSending): PictureMarks | null {
  const chat = useContext(ChatPicturesContext);
  const [pencil, setPencil] = useState(false);
  const [note, setNote] = useState<OpenNote | null>(null);
  const [stroke, showStroke] = useState<Stroke | null>(null);
  const latestStroke = useRef<Stroke | null>(null);
  const [batch, setBatch] = useState(true);
  const [listed, setListed] = useState(false);
  if (!chat || isExternalImageSource(image.src)) return null;

  const { drawing, sending } = chat.pictureOf(image);
  const noted = note?.image === image ? note : null;
  const open = drawing.marks.filter(isNoted).find(({ id }) => id === noted?.id) ?? null;
  const marks = drawing.marks.filter((mark) => mark === open || isKept(mark));
  const kept = { ...drawing, marks: drawing.marks.filter(isKept) };
  const edits = editsOf(kept.marks);
  const full = isFull(kept);
  const setStroke = (next: Stroke | null) => {
    latestStroke.current = next;
    showStroke(next);
  };
  const closeNote = () => setNote(null);
  const send = () => {
    if (sending) return;
    closeNote();
    setListed(false);
    if (natural) void chat.send(image, natural, after);
    else after.failed();
  };
  const remove = (ids: readonly number[]) => {
    chat.draw(image, (now) => removeMarks(now, ids));
    if (edits.every((edit) => edit.ids.every((id) => ids.includes(id)))) setListed(false);
  };
  const write = (text: string) => { if (open) chat.draw(image, (now) => writeNote(now, open.id, text)); };
  const submitNote = () => {
    closeNote();
    if (!batch && open?.note.trim()) send();
  };
  const place = (shape: MarkShape) => {
    if (shape.kind !== "line" && !full) setNote({ image, id: drawing.nextId, before: "" });
    chat.draw(image, (now) => placeMark(now, shape));
  };

  const takesKey = (event: KeyboardEvent): boolean => {
    if (imeComposing(event)) return false;
    if (event.key === "Escape") {
      if (latestStroke.current) setStroke(null);
      else if (listed) setListed(false);
      else if (open) {
        if (noted!.before) write(noted!.before);
        closeNote();
      } else return false;
      return true;
    }
    if (!open || !(event.target instanceof HTMLTextAreaElement)) return false;
    if (event.key === "Enter" && !event.shiftKey) submitNote();
    else if ((event.key === "Backspace" || event.key === "Delete") && !open.note) remove([open.id]);
    else return false;
    return true;
  };

  return {
    marks, edits, open, editing: Boolean(noted?.before), sending, full, stroke, setStroke, batch, setBatch, listed, setListed,
    drawing: !sending && (pencil || edits.length > 0),
    latestStroke: () => latestStroke.current,
    colourOf: (kind) => nextColour(kept, kind),
    toggleDrawing: () => setPencil(!pencil),
    place, write, closeNote, submitNote, remove, takesKey,
    openNote: (mark) => { setListed(false); setNote({ image, id: mark.id, before: mark.note }); },
    clear: () => { setListed(false); closeNote(); chat.draw(image, () => EMPTY_DRAWING); },
    send,
  };
}
