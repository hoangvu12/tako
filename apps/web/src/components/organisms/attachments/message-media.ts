import { FILE_MAX_BYTES } from "@/lib/composer-attachments";
import { t } from "@/lib/i18n";
import { requestMessageFile, type MessageAttachmentContext } from "./message-file";
import type { GalleryFile } from "./message-files";

const MEDIA_STALL_MS = 15_000;

const MEDIA_STALL_RETRIES = 2;

async function withStallRetry<T>(
  signal: AbortSignal,
  unavailable: string,
  load: (signal: AbortSignal, progress: () => void) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const controller = new AbortController();
    let stalled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const progress = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { stalled = true; controller.abort(); }, MEDIA_STALL_MS);
    };
    const forward = () => controller.abort();
    signal.addEventListener("abort", forward, { once: true });
    progress();
    try {
      return await load(controller.signal, progress);
    } catch (reason) {
      if (!stalled || signal.aborted) throw reason;
      if (attempt >= MEDIA_STALL_RETRIES) throw new Error(unavailable);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", forward);
    }
  }
}

const VIDEO_MIMES = ["video/mp4", "video/webm", "video/quicktime", "video/x-m4v"];

const AUDIO_MIMES = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/wav", "audio/x-wav", "audio/wave", "audio/ogg", "audio/opus", "audio/flac", "audio/x-flac"];

async function readMessageMedia(
  file: GalleryFile,
  message: MessageAttachmentContext,
  allowedMimes: readonly string[],
  unavailable: string,
  signal: AbortSignal,
  progress: () => void,
): Promise<Blob> {
  const response = await requestMessageFile(file.path, message, signal);
  progress();
  const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (!mime || !allowedMimes.includes(mime)) {
    await response.body?.cancel();
    throw new Error(unavailable);
  }
  const declared = Number(response.headers.get("content-length"));
  if (declared > FILE_MAX_BYTES) {
    await response.body?.cancel();
    throw new Error(t("attach.fileTooLarge"));
  }
  // A reverse proxy may omit Content-Length.
  const reader = response.body?.getReader();
  if (!reader) throw new Error(unavailable);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > FILE_MAX_BYTES) throw new Error(t("attach.fileTooLarge"));
      chunks.push(new Uint8Array(value));
      progress();
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return new Blob(chunks, { type: mime });
}

export function loadMessageVideo(
  file: GalleryFile,
  message: MessageAttachmentContext,
  signal: AbortSignal,
): Promise<Blob> {
  return withStallRetry(signal, t("attach.videoUnavailable"), (attempt, progress) => readMessageMedia(file, message, VIDEO_MIMES, t("attach.videoUnavailable"), attempt, progress));
}

export function loadMessageAudio(
  file: GalleryFile,
  message: MessageAttachmentContext,
  signal: AbortSignal,
): Promise<Blob> {
  return withStallRetry(signal, t("attach.audioUnavailable"), (attempt, progress) => readMessageMedia(file, message, AUDIO_MIMES, t("attach.audioUnavailable"), attempt, progress));
}
