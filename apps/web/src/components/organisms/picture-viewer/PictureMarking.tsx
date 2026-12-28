import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { composeMessage, handoffAttachmentImagePreview, imageAttachmentFromFile, optimisticImageAttachment, releaseAttachmentImagePreview } from "@/lib/composer-attachments";
import { withoutKey } from "@/lib/composer-secret";
import { changeDraftAttachmentPending, rememberFailedComposerSend } from "@/lib/drafts";
import { useFollowUpDefault } from "@/lib/follow-up";
import { EMPTY_DRAWING, editsOf, isFull, isKept, isNoted, nextColour, notesText, paintedPicture, placeMark, removeMarks, writeNote, type Drawing, type Edit, type Mark, type MarkShape, type NotedMark } from "@/lib/picture-marks";
import { removePlacedAttachment } from "@/lib/placed-upload";
import { randomUuid } from "@/lib/random-uuid";
import { imeComposing } from "@/lib/ime-composing";
import { changeMarkedPicture, markedPicture, redrawPicture, takeMarkedPictures, useMarkedPicture } from "@/lib/unsent-marks";
import type { Size } from "@/mobile/viewers/image-gesture";
import { optimisticMessageId } from "@/state/optimistic-id";
import { useStore, type Bot } from "@/state/store";
import { sentFollowUp } from "../../../../../../packages/shared/follow-up";
import { isExternalImageSource } from "@/components/organisms/attachments/external-images";
import { KeyGateWarning } from "@/components/organisms/composer/ComposerKeyWarning";
import { useKeyGate } from "@/components/organisms/composer/use-key-gate";
import type { ViewerImage } from "@/components/organisms/attachments/MessageImages";

interface Viewer {
  picture: RefObject<HTMLImageElement | null>;
  natural: Size | undefined;
  focus: () => void;
  close: () => void;
  sent: () => void;
  failed: () => void;
}

interface Shown { image: ViewerImage; element: HTMLImageElement; natural: Size }

interface ChatPictures {
  bot: Bot;
  keyOf: (image: ViewerImage) => string;
  send: (key: string, shown: Shown, viewer: Viewer) => Promise<void>;
}

const ChatPicturesContext = createContext<ChatPictures | null>(null);

function pictureKey(bot: Bot, { waitingAttachmentId, messageId = "", path, src }: ViewerImage): string {
  if (waitingAttachmentId) return waitingAttachmentId;
  const sendId = bot.messages.find(({ id }) => id === messageId)?.sendId;
  const message = sendId ? optimisticMessageId(sendId) : messageId;
  return JSON.stringify([bot.device?.id, bot.id, bot.threadId, message, path ?? src]);
}

export function PictureMarking({ bot, canWrite, children }: { bot: Bot; canWrite: boolean; children: ReactNode }) {
  const { state, dispatch } = useStore();
  const preferred = useFollowUpDefault();
  const { id: botId, threadId } = bot;
  const running = Boolean(bot.busy);
  const seesPictures = state.instances.find(({ instanceId }) => instanceId === bot.modelSelection.instanceId)?.capabilities?.images === true;

  const send = useCallback(async (key: string, { image, element, natural }: Shown, viewer: Viewer) => {
    const { drawing, sending } = markedPicture(key);
    const marks = drawing.marks.filter(isKept);
    if (sending || marks.length === 0) return;
    const draftId = `bot:${botId}:${threadId}`;
    const { name, waitingAttachmentId } = image;
    changeMarkedPicture(key, { sending: true, notSent: null });
    if (waitingAttachmentId) changeDraftAttachmentPending(draftId, true);
    try {
      const file = await paintedPicture(element, name, natural, marks);
      const placed = optimisticImageAttachment(file)!;
      const attachment = await imageAttachmentFromFile(file, placed, { threadId }).catch((error: unknown) => {
        releaseAttachmentImagePreview(placed);
        throw error;
      });
      handoffAttachmentImagePreview(attachment!.path, attachment!.previewUrl);
      const notes = notesText(marks);
      const text = [composeMessage("", [attachment!]), notes].filter(Boolean).join("\n\n");
      const sendId = randomUuid();
      dispatch({
        type: "send", botId, threadId, text, sendId,
        followUp: sentFollowUp({ running, alternate: false, preferred }) ?? undefined,
        onError: () => rememberFailedComposerSend(draftId, { sendId, text: notes, requestText: text, threadId, attachments: [attachment!] }),
      });
      if (waitingAttachmentId) removePlacedAttachment(draftId, waitingAttachmentId, threadId);
      takeMarkedPictures([key]);
      viewer.sent();
    } catch {
      changeMarkedPicture(key, { sending: false, notSent: { draftId, name } });
      viewer.failed();
    } finally {
      if (waitingAttachmentId) changeDraftAttachmentPending(draftId, false);
    }
  }, [botId, threadId, running, preferred, dispatch]);

  const chat = useMemo<ChatPictures | null>(
    () => canWrite && seesPictures ? { bot, keyOf: (image) => pictureKey(bot, image), send } : null,
    [canWrite, seesPictures, bot, send],
  );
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
  keyDialogOpen: boolean;
  warning: ReactNode;
  takesKey: (event: KeyboardEvent) => boolean;
}

export function usePictureMarks(image: ViewerImage, viewer: Viewer): PictureMarks | null {
  const chat = useContext(ChatPicturesContext);
  const [pencil, setPencil] = useState(false);
  const [note, setNote] = useState<OpenNote | null>(null);
  const [stroke, showStroke] = useState<Stroke | null>(null);
  const latestStroke = useRef<Stroke | null>(null);
  const [batch, setBatch] = useState(true);
  const [listed, setListed] = useState(false);
  const key = chat?.keyOf(image) ?? "";
  const { drawing, sending } = useMarkedPicture(key);
  const draw = (redraw: (drawing: Drawing) => Drawing) => redrawPicture(key, redraw);
  const rewriteNotes = (rewrite: (note: string) => string) =>
    draw((now) => now.marks.filter(isNoted).reduce((drawn, { id, note: words }) => writeNote(drawn, id, rewrite(words)), now));
  const notes = drawing.marks.filter(isNoted).map(({ note: words }) => words);
  const gate = useKeyGate({
    words: { read: () => JSON.stringify([key, notes]), whole: () => notes.join("\n"), subscribe: () => () => {} }, messages: chat?.bot.messages, botName: chat?.bot.name ?? "", bots: chat ? [chat.bot.id] : [],
    removeFromDraft: (secret) => {
      rewriteNotes((words) => words.includes(secret) ? withoutKey(words, secret) : words);
      viewer.close();
    },
    replaceInDraft: (secret, reference) => rewriteNotes((words) => words.replace(secret, reference)),
    landPaste: () => {},
    focus: viewer.focus,
  });
  if (!chat || isExternalImageSource(image.src)) return null;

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
    const { natural, picture: { current: element } } = viewer;
    if (sending || !natural || !element?.complete) return;
    closeNote();
    setListed(false);
    if (notes.some((words) => gate.holds(words, undefined))) return;
    void chat.send(key, { image, element, natural }, viewer);
  };
  const remove = (ids: readonly number[]) => {
    draw((now) => removeMarks(now, ids));
    if (edits.every((edit) => edit.ids.every((id) => ids.includes(id)))) setListed(false);
  };
  const write = (text: string) => { if (open) draw((now) => writeNote(now, open.id, text)); };
  const submitNote = () => {
    closeNote();
    if (!batch && open?.note.trim()) send();
  };
  const place = (shape: MarkShape) => {
    if (shape.kind !== "line" && !full) setNote({ image, id: drawing.nextId, before: "" });
    draw((now) => placeMark(now, shape));
  };

  const takesKey = (event: KeyboardEvent): boolean => {
    if (imeComposing(event)) return false;
    if (event.key === "Escape") {
      if (gate.dismissCard) gate.dismissCard();
      else if (latestStroke.current) setStroke(null);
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
    clear: () => { setListed(false); closeNote(); draw(() => EMPTY_DRAWING); },
    send, keyDialogOpen: gate.dialogOpen, warning: <KeyGateWarning gate={gate} onSend={send} />,
  };
}
