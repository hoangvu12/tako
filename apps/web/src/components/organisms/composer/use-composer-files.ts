import { useState, type SetStateAction } from "react";
import { useNotesIntake } from "./NotesWaiting";
import { notesInFiles } from "@/lib/assistant-notes";
import { appendPastedText, imageBytesLeft, imageSlotsLeft, optimisticImageAttachment, pendingFileAttachment, type Attachment, type FileAttachment, type PasteAttachment } from "@/lib/composer-attachments";
import { appendDraftAttachments, changeDraftAttachmentPending, getDraftAttachments, markDraftEdited } from "@/lib/drafts";
import { attachNotice, intakeFiles, uploadFailure, type AttachNotice } from "@/lib/intake-files";
import { removePlacedAttachment, retryPlacedUpload, sendPlacedUpload } from "@/lib/placed-upload";
import { savedHereIfAllowed } from "@/lib/saved";
import type { ComposerField } from "./use-composer-field";

export type ComposerFiles = ReturnType<typeof useComposerFiles>;

const pathOnThisComputer = (file: File): string => window.takoDesktop?.getPathForFile?.(file) ?? "";

export function useComposerFiles({ field, threadId, botId, setAttachments, takesImages }: {
  field: ComposerField;
  threadId: string | undefined;
  botId: string | undefined;
  setAttachments: (next: SetStateAction<Attachment[]>) => void;
  takesImages: boolean;
}) {
  const { draftId } = field;
  const [notice, setNotice] = useState<AttachNotice | null>(null);
  const [flash, setFlash] = useState<{ id: string; at: number } | null>(null);
  const takeNotes = useNotesIntake();

  const attached = () => getDraftAttachments(savedHereIfAllowed(), draftId);
  const edit = (next: SetStateAction<Attachment[]>) => { markDraftEdited(draftId); setAttachments(next); };
  const whilePending = async (work: () => Promise<void>) => {
    changeDraftAttachmentPending(draftId, true);
    try { await work(); } finally { changeDraftAttachmentPending(draftId, false); }
  };
  const uploadImage = async (file: File): Promise<Attachment | null> => {
    const placed = optimisticImageAttachment(file);
    if (!placed) return null;
    appendDraftAttachments(draftId, [placed]);
    await sendPlacedUpload(draftId, placed, file, threadId);
    return null;
  };
  const uploadFile = async (file: File): Promise<FileAttachment | "placed" | null> => {
    const placed = pendingFileAttachment(file);
    if (!placed) return null;
    appendDraftAttachments(draftId, [placed]);
    await sendPlacedUpload(draftId, placed, file, threadId);
    return "placed";
  };
  const bringIn = async (picked: File[]) => {
    const notes = await notesInFiles(picked);
    if (notes) takeNotes(notes.text, undefined, "drop", botId);
    const files = notes ? picked.filter((file) => !notes.names.includes(file.name)) : picked;
    if (!files.length) return;
    await whilePending(async () => {
      const now = attached();
      const taken = await intakeFiles(files, {
        allowImages: takesImages, getPath: pathOnThisComputer, uploadImage, uploadFile, imageSlots: imageSlotsLeft(now), imageBytes: imageBytesLeft(now),
      });
      appendDraftAttachments(draftId, taken.attachments);
      if (taken.notice) setNotice(taken.notice);
    });
  };

  return {
    notice, setNotice, flash, edit, attached, whilePending, uploadImage, uploadFile, bringIn,
    pick: async (picked: ArrayLike<File> | null) => {
      if (!picked?.length) return;
      await bringIn(Array.from(picked));
      field.refocusIfFree();
    },
    light: (id: string) => setFlash({ id, at: Date.now() }),
    remove: (id: string) => removePlacedAttachment(draftId, id, threadId),
    retry: (id: string) => {
      const failed = attached().find((attachment) => attachment.id === id);
      if (!failed || failed.kind === "paste") return;
      void whilePending(() => retryPlacedUpload(draftId, failed, threadId)).catch((error: unknown) => setNotice(attachNotice(() => [uploadFailure(failed.name, error)])));
    },
    typeOut: (paste: PasteAttachment) => {
      const text = appendPastedText(field.read(), paste.text);
      field.write(text);
      edit((all) => all.filter((one) => one.id !== paste.id));
      field.placeCaret(text.length);
    },
  };
}
