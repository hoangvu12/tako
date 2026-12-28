import type { ClipboardEvent } from "react";
import { useNotesIntake } from "./NotesWaiting";
import { useThreadRefs } from "@/components/organisms/chat/ThreadRefs";
import { looksLikeNotes } from "@/lib/assistant-notes";
import { attachedPaste, clipboardHasImages, clipboardImageFiles, imageBytesLeft, imageSentAsFile, imageSlotsLeft, isImageFile, isLongPaste, pasteAttachment, pastedTextFile } from "@/lib/composer-attachments";
import { t } from "@/lib/i18n";
import { attachNotice, imageLimitNotice, imagesAsFilesNotice, imagesThatFit, uploadFailure } from "@/lib/intake-files";
import { threadTokenFromPaste, threadTokenSpacing } from "@/lib/thread-refs";
import { useStore } from "@/state/store";
import type { ComposerField } from "./use-composer-field";
import type { ComposerFiles } from "./use-composer-files";

export function useComposerPaste({ field, files, threadId, botId, takesImages }: {
  field: ComposerField;
  files: ComposerFiles;
  threadId: string;
  botId: string | undefined;
  takesImages: boolean;
}) {
  const { dispatch } = useStore();
  const { threads, currentBotId } = useThreadRefs();
  const takeNotes = useNotesIntake();
  const sayError = (message: string) => dispatch({ type: "error", message, threadId });

  const attachImages = (images: File[]) => {
    if (!takesImages) return sayError(t("composer.error.noImages"));
    if (!images.length) return sayError(t("composer.error.clipboardImage"));
    const leftOut: string[] = [], attached = files.attached();
    const kept = imagesThatFit(images, imageSlotsLeft(attached), (names) => leftOut.push(...names), imageBytesLeft(attached));
    const asFiles = kept.filter(imageSentAsFile);
    files.setNotice(attachNotice(() => leftOut.length ? [imageLimitNotice(leftOut)] : [], () => asFiles.length ? [imagesAsFilesNotice(asFiles.map((file) => file.name))] : []));
    void files.whilePending(async () => {
      const uploads = await Promise.allSettled(kept.map((file) => imageSentAsFile(file) ? files.uploadFile(file) : files.uploadImage(file)));
      uploads.forEach((upload, index) => { if (upload.status === "rejected") sayError(uploadFailure(kept[index]!.name, upload.reason)); });
    });
  };

  const land = (pasted: string, start: number, end: number, browserWillType: boolean): boolean => {
    if (looksLikeNotes(pasted)) {
      takeNotes(pasted, undefined, "paste", botId);
      return true;
    }
    const text = field.read(), long = isLongPaste(pasted);
    const reference = threadTokenFromPaste(pasted, threads, currentBotId), spacing = threadTokenSpacing(text, start, end);
    const typed = reference ? spacing.lead + reference.token + spacing.trail : browserWillType || long ? null : pasted;
    if (typed !== null) {
      field.write(text.slice(0, start) + typed + text.slice(end));
      field.placeCaret(start + typed.length);
      return true;
    }
    if (!long) return false;
    const same = attachedPaste(files.attached(), pasted);
    if (same) { files.light(same.id); return true; }
    if (start !== end) {
      field.write(text.slice(0, start) + text.slice(end));
      field.caret.move(start);
    }
    const file = pastedTextFile(pasted);
    if (file) void files.whilePending(async () => { await files.uploadFile(file); }).catch((error: unknown) => files.setNotice(attachNotice(() => [uploadFailure(t("composer.pastedText"), error)])));
    else files.edit((all) => [...all, pasteAttachment(pasted)]);
    return true;
  };

  return {
    land: (pasted: string, start: number, end: number) => { land(pasted, start, end, false); },
    onPaste: (event: ClipboardEvent<HTMLTextAreaElement>, holdsForVault: (pasted: string, start: number, end: number) => boolean) => {
      const copied = Array.from(event.clipboardData.files ?? []);
      if (copied.some((file) => !isImageFile(file))) {
        event.preventDefault();
        void files.pick(copied);
        return;
      }
      const images = clipboardImageFiles(event.clipboardData);
      if (images.length || clipboardHasImages(event.clipboardData)) {
        event.preventDefault();
        attachImages(images);
        return;
      }
      const pasted = event.clipboardData.getData("text/plain"), { selectionStart, selectionEnd } = event.currentTarget;
      if (holdsForVault(pasted, selectionStart, selectionEnd) || land(pasted, selectionStart, selectionEnd, true)) event.preventDefault();
    },
  };
}
