import { canonicalDownloadFilename } from "@/lib/download-filename";
import { t } from "@/lib/i18n";
import { saveFile } from "@/lib/save-file";

export interface MessageAttachmentContext { threadId: string; messageId: string }

/**
 * Security: the host path never enters the browser URL; the server proves this message rendered an image at this source
 * offset.
 */
export function messageImagePreviewUrl(
  message: MessageAttachmentContext,
  sourceOffset: number,
): string {
  return `/api/threads/${encodeURIComponent(message.threadId)}/messages/${encodeURIComponent(message.messageId)}/file?preview=1&ref=${sourceOffset}`;
}

export async function messageImageOutsideWorkspace(src: string): Promise<boolean> {
  try {
    const response = await fetch(src, { cache: "no-store" });
    if (response.ok) {
      await response.body?.cancel();
      return false;
    }
    const body = await response.json().catch(() => null) as { code?: unknown } | null;
    return body?.code === "outside_workspace";
  } catch {
    return false;
  }
}

const FILE_GONE = "gone";

export const fileGone = (reason: unknown) => (reason as { code?: unknown } | null)?.code === FILE_GONE;

/** Security: never request a transcript path directly, even when it looks like a URL. */
export async function requestMessageFile(
  filePath: string,
  message: MessageAttachmentContext,
  signal: AbortSignal,
  folder?: { entry?: string; list?: boolean },
): Promise<Response> {
  const response = await fetch(`/api/threads/${encodeURIComponent(message.threadId)}/messages/${encodeURIComponent(message.messageId)}/file`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      path: filePath,
      ...(folder?.entry !== undefined ? { entry: folder.entry } : folder?.list ? { listFolder: true } : {}),
    }),
    signal,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string; code?: string } | null;
    if (response.status === 404 || response.status === 410) throw Object.assign(new Error(t("attach.gone")), { code: FILE_GONE });
    throw Object.assign(new Error(body?.error ?? t("attach.downloadFailed")), { code: body?.code });
  }
  return response;
}

export async function savePicture(src: string, name: string): Promise<void> {
  const response = await fetch(src);
  if (!response.ok) throw new Error(t("attach.imageUnavailable"));
  const picture = await response.blob();
  await saveFile(new File([picture], canonicalDownloadFilename({ fallback: name, source: src, mime: picture.type }), { type: picture.type }));
}
