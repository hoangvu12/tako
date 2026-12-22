// Security: model text never turns an arbitrary local path into a browser request; transcript paths resolve through
// attachmentImageUrl.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Check,
  Download,
  Eye,
  FileText,
  FolderOpen,
  ImageOff,
  LoaderCircle,
  RotateCcw,
} from "../icons";

import {
  attachmentBasename,
  attachmentImageUrl,
  type TranscriptFileAttachment,
  type TranscriptImageAttachment,
} from "@/lib/composer-attachments";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { FilePreviewButton } from "./FilePreviewButton";
import { chipNameAction, SaveIconButton, useFilePreview } from "./HtmlFilePreview";
import { ImageLoading } from "./ImageLoading";
import { AttachmentPreviewDialog } from "./ImagePreviewDialog";
import { imageReady, knownImageSize, noteImageLoaded, reservedAspect, type MediaSize } from "@/lib/image-cache";
import { canonicalDownloadFilename } from "@/lib/download-filename";
import { friendlyError } from "@/lib/plain-error";
import { phoneBridge } from "@/lib/phone-bridge";

export { canonicalDownloadFilename, contentDispositionFilename, safeDownloadFilename } from "@/lib/download-filename";

export interface PreviewImage {
  src: string;
  name: string;
  downloadUrl?: string;
  downloadName?: string;
  openUrl?: string;
  path?: string;
  /** The picture's own size when known before it loads; its box is reserved from this. */
  size?: MediaSize;
}

export interface MessageAttachmentContext { threadId: string; messageId: string }

export function previewImage(path: string, name = attachmentBasename(path), media?: Readonly<Record<string, MediaSize>>): PreviewImage | null {
  const src = attachmentImageUrl(path);
  if (!src) return null;
  const size = knownImageSize(path, media);
  return {
    src,
    name,
    path,
    downloadUrl: src,
    downloadName: canonicalDownloadFilename({ fallback: name, source: path }),
    ...(size ? { size } : {}),
  };
}

export function imageGalleryLayout(count: number): string {
  if (count <= 1) return "w-[min(32rem,70vw)] grid-cols-1";
  if (count === 2) return "w-[min(36rem,70vw)] grid-cols-2";
  return "w-[min(38rem,70vw)] grid-cols-2 sm:grid-cols-3";
}

export function isExternalImageSource(src: string): boolean {
  const value = src.trim();
  // The URL parser drops embedded ASCII tab/LF/CR and treats backslashes as slashes for special schemes.
  const networkSpelling = value.replace(/[\t\n\r]/g, "").replace(/\\/g, "/");
  // Chromium canonicalizes special-scheme variants (`https:host/x`, `https:/host/x`, backslashes) into network
  // requests.
  return networkSpelling.startsWith("//") || /^https?:/i.test(networkSpelling);
}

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

function revokeObjectUrlLater(url: string): void {
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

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

/** The error code a message file request fails with when the file or its message is no longer there. */
export const FILE_GONE = "gone";
export const fileGone = (reason: unknown) => (reason as { code?: unknown } | null)?.code === FILE_GONE;

export interface MessageFolderListing {
  name: string;
  entries: { name: string; bytes: number; mime: string }[];
  truncated: boolean;
}

export function useLocalFileSave(filePath: string, name?: string, message?: MessageAttachmentContext, entry?: string) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [folder, setFolder] = useState<MessageFolderListing | null>(null);
  const [reason, setReason] = useState("");
  const [savedTo, setSavedTo] = useState("");
  const [outsideWorkspace, setOutsideWorkspace] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef<AbortController | null>(null);
  const saving = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current?.abort();
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, []);

  useEffect(() => {
    request.current?.abort();
    request.current = null;
    saving.current = false;
    setReason("");
    setSavedTo("");
    setOutsideWorkspace(false);
    setFolder(null);
    setState("idle");
  }, [filePath, entry, message?.messageId, message?.threadId]);

  const save = useCallback(async () => {
    if (saving.current) return;
    if (!message) {
      setReason(t("attach.unavailableOld"));
      setState("failed");
      return;
    }
    saving.current = true;
    if (resetTimer.current) {
      clearTimeout(resetTimer.current);
      resetTimer.current = null;
    }
    setReason("");
    setOutsideWorkspace(false);
    setState("saving");
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await requestMessageFile(filePath, message, controller.signal, entry === undefined ? { list: true } : { entry });
      if (response.headers.get("x-dusk-folder") === "1") {
        const listing = await response.json() as MessageFolderListing;
        if (!mounted.current || controller.signal.aborted) return;
        setFolder(listing);
        setState("idle");
        return;
      }
      const blob = await response.blob();
      if (!mounted.current || controller.signal.aborted) return;
      const saved = canonicalDownloadFilename({
        contentDisposition: response.headers.get("content-disposition"),
        fallback: name || entry || attachmentBasename(filePath),
        source: filePath,
        mime: blob.type || response.headers.get("content-type"),
      });
      const phone = phoneBridge();
      // a phone's web view drops a download link's click: the file goes to the share sheet (Save to Files) instead
      if (phone) {
        if (!phone.shareFile) throw new Error(t("mobile.file.cannotSave"));
        await phone.shareFile(new File([blob], saved, { type: blob.type || "application/octet-stream" }));
        if (!mounted.current || controller.signal.aborted) return;
        setState("idle");
        return;
      }
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = saved;
        link.style.display = "none";
        document.body.append(link);
        try {
          link.click();
        } finally {
          link.remove();
        }
      } finally {
        // Chromium may not consume a blob URL until after the click task ends.
        revokeObjectUrlLater(url);
      }
      if (!mounted.current || controller.signal.aborted) return;
      setSavedTo(saved);
      setState("saved");
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => {
        if (mounted.current) setState("idle");
      }, 4000);
    } catch (error) {
      if (!mounted.current || controller.signal.aborted) return;
      setReason(friendlyError(error, t("attach.saveFailed")));
      setOutsideWorkspace((error as { code?: unknown } | null)?.code === "outside_workspace");
      setState("failed");
    } finally {
      if (request.current === controller) {
        request.current = null;
        saving.current = false;
      }
    }
  }, [filePath, entry, message?.messageId, message?.threadId, name]);

  return { state, reason, savedTo, outsideWorkspace, folder, save };
}

export function saveFailureText(save: { reason: string; outsideWorkspace: boolean }): string {
  return save.outsideWorkspace ? t("attach.outsideWorkspace") : save.reason;
}

function folderFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round(bytes / (1024 * 102.4)) / 10} MB`;
}

function MessageFolderFile({ folderPath, name, bytes, message }: {
  folderPath: string;
  name: string;
  bytes: number;
  message: MessageAttachmentContext;
}) {
  const save = useLocalFileSave(folderPath, name, message, name);
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-1.5">
      <button
        type="button"
        onClick={() => void save.save()}
        disabled={save.state === "saving"}
        aria-label={t("attach.saveAria", { name })}
        className="inline-flex min-h-8 min-w-0 items-center gap-1 break-all text-start text-accent underline decoration-accent/40 hover:decoration-accent disabled:cursor-wait"
      >
        {save.state === "saving" ? (
          <LoaderCircle size={12} className="shrink-0 animate-spin" aria-hidden="true" />
        ) : save.state === "saved" ? (
          <Check size={12} className="shrink-0 text-success" aria-hidden="true" />
        ) : (
          <FileText size={12} className="shrink-0" aria-hidden="true" />
        )}
        {name}
      </button>
      <span className="text-ink-secondary">{folderFileSize(bytes)}</span>
      {save.state === "failed" && <span role="alert" className="text-danger">{save.reason}</span>}
    </li>
  );
}

export function MessageFolderFiles({ folderPath, listing, message }: {
  folderPath: string;
  listing: MessageFolderListing;
  message: MessageAttachmentContext;
}) {
  return (
    <span dir="ltr" className="block w-full text-[12px] [unicode-bidi:isolate]">
      {listing.entries.length === 0 ? (
        <span className="text-ink-secondary">{t("attach.folderEmpty")}</span>
      ) : (
        <ul aria-label={t("attach.folderFilesAria", { name: listing.name })} className="flex flex-col gap-0.5 ps-1">
          {listing.entries.map((entry) => (
            <MessageFolderFile key={entry.name} folderPath={folderPath} name={entry.name} bytes={entry.bytes} message={message} />
          ))}
        </ul>
      )}
      {listing.truncated && <span className="text-ink-secondary">{t("attach.folderTruncated")}</span>}
    </span>
  );
}

const REVEALABLE_PATH = /^(?:\/(?!\/)|[a-zA-Z]:[\\/])/;
function revealBridge(): NonNullable<Window["duskDesktop"]>["revealInFolder"] {
  const duskDesktop = typeof window === "undefined" ? undefined : window.duskDesktop;
  return duskDesktop?.remoteClient?.active ? undefined : duskDesktop?.revealInFolder;
}

export function OutsideWorkspaceFile({ filePath }: { filePath: string }) {
  const [problem, setProblem] = useState("");
  const reveal = revealBridge();
  if (!reveal || !REVEALABLE_PATH.test(filePath)) {
    return (
      <code title={t("attach.outsideWorkspacePath")} className="select-all break-all text-ink">
        {filePath}
      </code>
    );
  }
  const show = async () => {
    setProblem("");
    try {
      const result = await reveal(filePath);
      if (result === "missing") setProblem(t("attach.revealMissing"));
      else if (result !== "shown") setProblem(t("attach.revealFailed"));
    } catch {
      setProblem(t("attach.revealFailed"));
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={() => void show()}
        title={filePath}
        className="inline-flex items-center gap-1 text-accent underline decoration-accent/40 hover:decoration-accent"
      >
        <FolderOpen size={12} className="shrink-0" aria-hidden="true" />
        {t("attach.showInFolder")}
      </button>
      {problem && <span role="alert" className="text-danger">{problem}</span>}
    </>
  );
}

export function AttachmentThumbnail({
  image,
  onPreview,
  className,
  eager = false,
  explainRefusal = false,
  label,
  onSize,
  fit,
  style,
}: {
  image: PreviewImage;
  onPreview: () => void;
  className?: string;
  eager?: boolean;
  explainRefusal?: boolean;
  label?: string;
  onSize?: (size: { width: number; height: number }) => void;
  /** A caller that sized the box itself says how the picture fills it; otherwise unknown sizes letterbox. */
  fit?: "cover" | "contain";
  /** A box the caller reserved itself (it wins over the thumbnail's own). */
  style?: React.CSSProperties;
}) {
  // Callers key this by src: resetting in an effect races a cached image's onLoad, which can fire before the effect
  // runs.
  const [warm] = useState(() => imageReady(image.src));
  const [state, setState] = useState<"loading" | "ready" | "failed">(warm ? "ready" : "loading");
  const [attempt, setAttempt] = useState(0);
  const [outsideWorkspace, setOutsideWorkspace] = useState(false);
  // decided once, before any byte: a size learned on load never reshapes a box already on screen
  const [box] = useState(() => reservedAspect(image.size ?? knownImageSize(image.src)));

  return (
    <span
      style={{ aspectRatio: String(box.ratio), ...style }}
      data-reserved={box.known ? "size" : "default"}
      className={cn("group/image relative block min-w-0 overflow-hidden rounded-xl border border-transparent bg-inset", className)}
    >
      {state === "loading" && <ImageLoading name={image.name} className="absolute inset-0 bg-raised/65" />}
      {state === "failed" ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center text-ink-secondary" role="alert">
          <ImageOff size={22} />
          {outsideWorkspace ? (
            <span className="max-w-full text-[12px]">{t("attach.imageOutsideWorkspace")}</span>
          ) : (
            <span className="max-w-full truncate text-[12px]">{t("attach.imageUnavailable")}</span>
          )}
          {!outsideWorkspace && <span
            role="button"
            tabIndex={0}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setState("loading");
              setAttempt((value) => value + 1);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              event.stopPropagation();
              setState("loading");
              setAttempt((value) => value + 1);
            }}
            className="flex h-6 items-center gap-1 rounded-full bg-ink/[0.06] px-2.5 text-[12px] leading-4 text-ink transition-colors hover:bg-ink/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            aria-label={t("attach.retryAria", { name: image.name })}
          >
            <RotateCcw size={12} aria-hidden="true" /> {t("chat.retry")}
          </span>}
        </span>
      ) : (
        <span
          role="button"
          tabIndex={state === "ready" ? 0 : -1}
          aria-disabled={state !== "ready"}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (state === "ready") onPreview();
          }}
          onKeyDown={(event) => {
            if (state === "ready" && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault();
              onPreview();
            }
          }}
          className="absolute inset-0 block size-full cursor-pointer text-left transition-[filter] duration-[160ms] ease-[ease] hover:brightness-[1.04] focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-accent/60 aria-disabled:cursor-default"
          aria-label={label ?? t("attach.previewImageAria", { name: image.name })}
          title={t("attach.previewAria", { name: image.name })}
        >
          <img
            key={`${image.src}:${attempt}`}
            src={image.src}
            alt={image.name}
            loading={eager || warm ? "eager" : "lazy"}
            decoding={warm ? "sync" : "async"}
            fetchPriority={eager ? "high" : undefined}
            onLoad={(event) => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (naturalWidth > 0 && naturalHeight > 0) onSize?.({ width: naturalWidth, height: naturalHeight });
              noteImageLoaded(image.src, event.currentTarget);
              setState("ready");
            }}
            onError={() => {
              setState("failed");
              if (explainRefusal) void messageImageOutsideWorkspace(image.src).then(setOutsideWorkspace);
            }}
            className={cn(
              "block size-full transition-opacity duration-[180ms] ease-[ease]",
              (fit ?? (box.known ? "cover" : "contain")) === "cover" ? "object-cover" : "object-contain",
              state === "ready" ? "opacity-100" : "opacity-0",
            )}
          />
        </span>
      )}
    </span>
  );
}

export function AttachedImageGallery({
  paths,
  className,
  eager = false,
}: {
  paths: Array<string | TranscriptImageAttachment>;
  className?: string;
  eager?: boolean;
}) {
  const images = useMemo(() => paths.flatMap((reference) => {
    if (typeof reference !== "string" && !reference.private) return [];
    const path = typeof reference === "string" ? reference : reference.path;
    const name = typeof reference === "string" ? undefined : reference.name;
    const image = previewImage(path, name);
    return image ? [image] : [];
  }), [paths]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  if (images.length === 0) return null;
  return (
    <>
      <div className={cn("mb-2 grid max-w-full gap-2", imageGalleryLayout(images.length), className)}>
        {images.map((image, index) => (
          <AttachmentThumbnail key={`${image.src}:${index}`} image={image} onPreview={() => setSelectedIndex(index)} eager={eager} />
        ))}
      </div>
      {selectedIndex !== null && images[selectedIndex] && (
        <AttachmentPreviewDialog
          image={images[selectedIndex]}
          images={images}
          initialIndex={selectedIndex}
          onClose={() => setSelectedIndex(null)}
        />
      )}
    </>
  );
}

/** grok's single inline image: as wide as the picture up to 560px, never taller than 200px. */
export const MARKDOWN_IMAGE = { maxWidth: 560, maxHeight: 200 } as const;

/** The box an inline image keeps from first paint to load: its own shape when known, else 560 by at most 200, letterboxed. */
export function markdownImageBox(size: MediaSize | undefined): { width: string; aspectRatio: string; maxHeight: number; known: boolean } {
  const { ratio, known } = reservedAspect(size, 4 / 3, [0.2, 5]);
  const width = known ? Math.min(size!.w, MARKDOWN_IMAGE.maxWidth, Math.round(MARKDOWN_IMAGE.maxHeight * ratio)) : MARKDOWN_IMAGE.maxWidth;
  return { width: `min(100%, ${width}px)`, aspectRatio: String(ratio), maxHeight: MARKDOWN_IMAGE.maxHeight, known };
}

interface ImageSet {
  show: (order: number, image: PreviewImage) => () => void;
  open: (order: number) => void;
}

const ImageSetContext = createContext<ImageSet | null>(null);

export function MessageImageViewer({ children }: { children: ReactNode }) {
  const shown = useRef(new Map<number, PreviewImage>());
  const [viewing, setViewing] = useState<{ images: PreviewImage[]; index: number } | null>(null);
  const set = useMemo<ImageSet>(() => ({
    show(order, image) {
      shown.current.set(order, image);
      return () => {
        if (shown.current.get(order) === image) shown.current.delete(order);
      };
    },
    open(order) {
      const entries = [...shown.current].sort(([a], [b]) => a - b);
      const index = entries.findIndex(([at]) => at === order);
      if (index >= 0) setViewing({ images: entries.map(([, image]) => image), index });
    },
  }), []);
  return (
    <ImageSetContext.Provider value={set}>
      {children}
      {viewing && <AttachmentPreviewDialog image={viewing.images[viewing.index]!} images={viewing.images} initialIndex={viewing.index} onClose={() => setViewing(null)} />}
    </ImageSetContext.Provider>
  );
}

export function MarkdownImagePreview({
  src,
  name,
  openUrl,
  message,
  filePath,
  sourceOffset,
  size,
  fillsTile = false,
  label = t("attach.openFullScreen"),
}: {
  src: string;
  name: string;
  openUrl?: string;
  message?: MessageAttachmentContext;
  filePath?: string;
  sourceOffset?: number;
  size?: MediaSize;
  fillsTile?: boolean;
  label?: string;
}) {
  const set = useContext(ImageSetContext);
  const [box] = useState(() => markdownImageBox(size ?? knownImageSize(filePath ?? src)));
  const frame = fillsTile ? { height: "100%" } : { aspectRatio: box.aspectRatio, maxHeight: box.maxHeight };
  const containerRef = useRef<HTMLSpanElement>(null);
  const threadId = message?.threadId;
  const messageId = message?.messageId;
  const localSourceOffset = typeof sourceOffset === "number" && Number.isSafeInteger(sourceOffset) && sourceOffset >= 0
    ? sourceOffset
    : null;
  const localMessageImage = Boolean(
    filePath && threadId && messageId && localSourceOffset !== null,
  );
  const localImageKey = localMessageImage ? `${threadId}\u0000${messageId}\u0000${localSourceOffset}` : null;
  const [visibleLocalImageKey, setVisibleLocalImageKey] = useState<string | null>(null);
  const external = !filePath && isExternalImageSource(src);
  const [approvedExternalSource, setApprovedExternalSource] = useState<string | null>(null);

  useEffect(() => {
    if (!localImageKey) return;
    const element = containerRef.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setVisibleLocalImageKey(localImageKey);
      return;
    }
    setVisibleLocalImageKey(null);
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setVisibleLocalImageKey(localImageKey);
      observer.disconnect();
    }, { rootMargin: "320px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [localImageKey]);

  const externalAllowed = !external || approvedExternalSource === src;
  const viewableSource = !externalAllowed ? null
    : !localMessageImage ? (filePath ? null : src)
    : messageImagePreviewUrl({ threadId: threadId!, messageId: messageId! }, localSourceOffset!);
  const visibleSource = localMessageImage && visibleLocalImageKey !== localImageKey ? null : viewableSource;
  const image = useMemo<PreviewImage>(() => ({
    src: viewableSource ?? "",
    name,
    openUrl,
    downloadUrl: localMessageImage ? viewableSource ?? undefined : undefined,
    downloadName: localMessageImage
      ? canonicalDownloadFilename({ fallback: name, source: filePath })
      : undefined,
    ...(size ? { size } : {}),
  }), [viewableSource, name, openUrl, localMessageImage, filePath, size]);
  const order = sourceOffset ?? -1;
  useEffect(() => {
    if (!set || !image.src) return;
    return set.show(order, image);
  }, [set, order, image]);
  return (
    <span ref={containerRef} data-markdown-image={box.known ? "size" : "default"} className={fillsTile ? "block size-full" : "my-2 block max-w-full"} style={fillsTile ? undefined : { width: box.width }}>
      {external && !externalAllowed ? (
        <span style={frame} className="flex flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-transparent bg-inset px-4 text-center text-[12px] text-ink-secondary">
          <ImageOff size={20} />
          <span>{t("attach.externalHidden")}</span>
          <button type="button" className="rounded-md border border-transparent bg-panel px-2.5 py-1 text-ink hover:bg-raised" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setApprovedExternalSource(src); }}>{t("attach.loadImage")}</button>
        </span>
      ) : filePath && !localMessageImage ? (
        <span style={frame} className="flex items-center justify-center gap-2 rounded-xl border border-transparent bg-inset text-[12px] text-ink-secondary" role="alert">
          <ImageOff size={17} /> {t("attach.oldImage")}
        </span>
      ) : visibleSource ? (
        <AttachmentThumbnail key={visibleSource} image={{ ...image, src: visibleSource }} onPreview={() => set?.open(order)} style={frame}
          fit={fillsTile ? "cover" : "contain"} className={fillsTile ? "size-full rounded-none border-0 bg-transparent" : "w-full"} label={label} eager explainRefusal={localMessageImage} />
      ) : (
        <ImageLoading name={name} style={frame} className="w-full rounded-xl border border-transparent bg-inset" />
      )}
      {openUrl && !fillsTile && (
        <a href={openUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex text-[11px] text-accent hover:underline">
          Open original
        </a>
      )}
    </span>
  );
}

/** The coloured band at the foot of grok's file glyph, by the kind of document. */
function fileBand(name: string): string {
  const ext = name.split(".").at(-1)?.toLowerCase() ?? "";
  if (ext === "pdf") return "#fb2b3e";
  if (["xls", "xlsx", "csv", "tsv", "numbers"].includes(ext)) return "#14c16f";
  if (["doc", "docx", "pages", "rtf", "txt", "md"].includes(ext)) return "#1e86fc";
  if (["ppt", "pptx", "key"].includes(ext)) return "#fd690f";
  if (["zip", "tar", "gz", "rar", "7z"].includes(ext)) return "#a06b39";
  return "rgb(28 28 28 / 0.24)";
}

export function FileGlyph({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="chat-file-glyph pointer-events-none relative flex h-10 w-8 shrink-0 flex-col overflow-hidden rounded-[6px] bg-composer">
      <span className="mx-1 mt-1 h-1 rounded-[2px] bg-ink/[0.18]" />
      <span className="mx-1 mt-[3px] h-1 w-[11px] rounded-[2px] bg-ink/[0.18]" />
      <span className="mx-1 mt-[3px] h-1 w-[11px] rounded-[2px] bg-ink/[0.18]" />
      <span className="mt-auto h-3 w-full" style={{ backgroundColor: fileBand(name) }} />
    </span>
  );
}

/** Grok's file card: a white 72px card with a small paper glyph, the name with its extension kept, and a round action. */
function FileCard({ file, message, save, preview, retryable, className }: {
  file: TranscriptFileAttachment;
  message: MessageAttachmentContext;
  save: ReturnType<typeof useLocalFileSave>;
  preview: ReturnType<typeof useFilePreview>;
  retryable: boolean;
  className?: string;
}) {
  const failed = save.state === "failed";
  const dot = file.name.lastIndexOf(".");
  const base = dot > 0 ? file.name.slice(0, dot) : file.name;
  const ext = dot > 0 ? file.name.slice(dot) : "";
  const kind = ext.slice(1).toUpperCase() || t("attach.file");
  const meta = save.state === "saving" ? t("attach.downloading") : save.state === "saved" ? t("attach.downloaded") : failed ? saveFailureText(save) : file.bytes ? `${kind} · ${folderFileSize(file.bytes)}` : kind;
  return (
    <section data-file-card="" className={cn("chat-file-card relative flex h-[72px] w-[354px] max-w-full items-center gap-[14px] rounded-[22px] bg-composer ps-5 pe-5", className)}
      title={save.state === "saved" && save.savedTo ? t("attach.savedTo", { path: save.savedTo }) : file.name}>
      <button type="button" {...chipNameAction(preview, save, file.name, retryable)}
        className="absolute inset-0 rounded-[22px] focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-focus disabled:cursor-wait" />
      <FileGlyph name={file.name} />
      <span className="pointer-events-none flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 text-[14px] font-medium leading-5 text-ink"><span className="min-w-0 truncate">{base}</span><span className="shrink-0">{ext}</span></span>
        <span role={failed ? "alert" : save.state === "idle" ? undefined : "status"} className={cn("truncate text-[13px] leading-[18px]", failed ? "text-danger" : "text-ink-secondary")}>{meta}</span>
      </span>
      <span className="relative flex shrink-0">
        {preview.opens ? <SaveIconButton name={file.name} save={save} retryable={retryable} /> : <FilePreviewButton path={file.path} name={file.name} message={message} />}
      </span>
      {preview.dialog}
    </section>
  );
}

export function AttachedFileChip({ file, message, linked = false, compact = false, card = false, className }: {
  file: TranscriptFileAttachment;
  message?: MessageAttachmentContext;
  linked?: boolean;
  compact?: boolean;
  /** Simple mode's transcript: grok's white file card. */
  card?: boolean;
  className?: string;
}) {
  const save = useLocalFileSave(file.path, file.name, message);
  const preview = useFilePreview(file.path, file.name, message);
  const failed = save.state === "failed";
  const retryable = failed && !save.outsideWorkspace;
  if (compact) return <CompactFileChip file={file} message={message} linked={linked} save={save} preview={preview} className={className} />;
  if (card && message && (file.private || linked)) return <FileCard file={file} message={message} save={save} preview={preview} retryable={retryable} className={className} />;
  if (!message || (!file.private && !linked)) {
    return (
      <div title={t("attach.legacyFile", { name: file.name })} className={cn("flex max-w-[280px] items-center gap-2 overflow-hidden rounded-lg border border-transparent bg-inset/70 px-2.5 py-2 text-[12px] text-ink-secondary", className)}>
        <FileText size={14} className="shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-ink">{file.name}</span>
        <span className="text-[11px]">{t("attach.unavailable")}</span>
      </div>
    );
  }
  return (
    <div
      title={save.state === "saved" && save.savedTo ? t("attach.savedTo", { path: save.savedTo }) : file.name}
      className={cn("max-w-[280px] overflow-hidden rounded-lg border border-transparent bg-inset/70 text-[12px] text-ink-secondary", className)}
    >
      <div className="flex items-center pe-1">
        <button
          type="button"
          {...chipNameAction(preview, save, file.name, retryable)}
          className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left transition-colors hover:bg-raised/70 focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-accent/60 disabled:cursor-wait disabled:hover:bg-transparent"
        >
          <FileText size={14} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-ink">{file.name}</span>
          {preview.opens ? <Eye size={13} className="shrink-0" /> : save.state === "saving" ? (
            <LoaderCircle size={13} className="shrink-0 animate-spin" />
          ) : save.state === "saved" ? (
            <Check size={13} className="shrink-0 text-success" />
          ) : failed ? (
            retryable && <RotateCcw size={13} className="shrink-0 text-danger" />
          ) : (
            <Download size={13} className="shrink-0" />
          )}
        </button>
        {preview.opens ? <SaveIconButton name={file.name} save={save} retryable={retryable} /> : <FilePreviewButton path={file.path} name={file.name} message={message} />}
        {preview.dialog}
      </div>
      {save.state !== "idle" && (
        <div
          role={failed ? "alert" : "status"}
          className={cn(
            "border-t border-transparent px-2.5 py-1.5 text-[11px]",
            failed ? "text-danger" : save.state === "saved" ? "text-success" : "text-ink-secondary",
          )}
        >
          {save.state === "saving"
            ? t("attach.downloading")
            : save.state === "saved"
              ? t("attach.downloaded")
              : saveFailureText(save)}
          {failed && save.outsideWorkspace && (
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5">
              <OutsideWorkspaceFile filePath={file.path} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const FILE_CHIP = "inline-flex h-7 max-w-[16rem] items-center rounded-full bg-ink/[0.06] text-[13px] leading-none text-ink-secondary";

function CompactFileChip({ file, message, linked, save, preview, className }: {
  file: TranscriptFileAttachment;
  message?: MessageAttachmentContext;
  linked: boolean;
  save: ReturnType<typeof useLocalFileSave>;
  preview: ReturnType<typeof useFilePreview>;
  className?: string;
}) {
  const failed = save.state === "failed";
  const retryable = failed && !save.outsideWorkspace;
  const name = <span dir="auto" className="min-w-0 truncate text-ink [unicode-bidi:isolate]">{file.name}</span>;
  if (!message || (!file.private && !linked)) {
    return (
      <span title={t("attach.legacyFile", { name: file.name })} className={cn(FILE_CHIP, "gap-1.5 px-2.5", className)}>
        <FileText size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
        {name}
        <span className="shrink-0 text-[12px]">{t("attach.unavailable")}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex max-w-full flex-col items-start gap-1">
      <span
        title={save.state === "saved" && save.savedTo ? t("attach.savedTo", { path: save.savedTo }) : file.name}
        className={cn(FILE_CHIP, "file-chip pe-0.5", className)}
      >
        <button
          type="button"
          {...chipNameAction(preview, save, file.name, retryable)}
          className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-full ps-2.5 pe-2 transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-wait"
        >
          <FileText size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          {name}
          {preview.opens ? <Eye size={13} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /> : save.state === "saving" ? (
            <LoaderCircle size={13} className="shrink-0 animate-spin" aria-hidden="true" />
          ) : save.state === "saved" ? (
            <Check size={13} className="shrink-0 text-success" aria-hidden="true" />
          ) : failed ? (
            retryable && <RotateCcw size={13} className="shrink-0 text-danger" aria-hidden="true" />
          ) : (
            <Download size={13} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          )}
        </button>
        {preview.opens ? <SaveIconButton name={file.name} save={save} retryable={retryable} /> : <FilePreviewButton path={file.path} name={file.name} message={message} />}
        {preview.dialog}
      </span>
      {save.state !== "idle" && save.state !== "saved" && (
        <span role={failed ? "alert" : "status"} className={cn("px-2.5 text-[12px]", failed ? "text-danger" : "text-ink-secondary")}>
          {save.state === "saving" ? t("attach.downloading") : saveFailureText(save)}
          {failed && save.outsideWorkspace && (
            <span className="ms-1.5 inline-flex flex-wrap items-center gap-x-1.5"><OutsideWorkspaceFile filePath={file.path} /></span>
          )}
        </span>
      )}
      {save.state === "saved" && <span role="status" className="sr-only">{t("attach.downloaded")}</span>}
    </span>
  );
}

/** Security: transcript paths stay inert until the person asks the desktop shell to validate and save a copy. */
export function AttachedFileChips({ files, className, message }: { files: TranscriptFileAttachment[]; className?: string; message?: MessageAttachmentContext }) {
  if (files.length === 0) return null;
  return (
    <div className={cn("mb-2 flex max-w-full flex-wrap justify-end gap-1.5", className)}>
      {files.map((file, index) => (
        <AttachedFileChip key={`${file.path}:${index}`} file={file} message={message} />
      ))}
    </div>
  );
}
