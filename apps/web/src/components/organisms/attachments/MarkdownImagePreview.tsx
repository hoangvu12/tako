import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/atoms/Button";
import { TextLink } from "@/components/atoms/TextButton";
import { ImageLoading } from "@/components/organisms/attachments/ImageLoading";
import { ImageOff } from "@/icons";
import { cn } from "@/lib/cn";
import { canonicalDownloadFilename } from "@/lib/download-filename";
import { t } from "@/lib/i18n";
import { knownImageSize, reservedAspect, type MediaSize } from "@/lib/image-cache";
import { AttachmentThumbnail, type PreviewImage } from "./AttachmentThumbnail";
import { approveExternalImages, needsExternalApproval, useExternalApproval } from "./external-images";
import { messageImagePreviewUrl, type MessageAttachmentContext } from "./message-file";
import { useViewerImage } from "./MessageImages";

export const MARKDOWN_IMAGE = { maxWidth: 560, maxHeight: 200 } as const;

export function markdownImageBox(size: MediaSize | undefined): { width: string; aspectRatio: string; maxHeight: number; known: boolean } {
  const { ratio, known } = reservedAspect(size, 4 / 3, [0.2, 5]);
  const width = known ? Math.min(size!.w, MARKDOWN_IMAGE.maxWidth, Math.round(MARKDOWN_IMAGE.maxHeight * ratio)) : MARKDOWN_IMAGE.maxWidth;
  return { width: `min(100%, ${width}px)`, aspectRatio: String(ratio), maxHeight: MARKDOWN_IMAGE.maxHeight, known };
}

export function LoadExternalButton({ sources, label }: { sources: readonly string[]; label: string }) {
  return (
    <Button size="row" onClick={(event) => { event.preventDefault(); event.stopPropagation(); approveExternalImages(sources); }}>{label}</Button>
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
  const [box] = useState(() => markdownImageBox(size ?? knownImageSize(filePath ?? src)));
  const frame = fillsTile ? { height: "100%" } : { aspectRatio: box.aspectRatio, maxHeight: box.maxHeight };
  const threadId = message?.threadId;
  const messageId = message?.messageId;
  const localMessageImage = Boolean(
    filePath && threadId && messageId && sourceOffset !== undefined,
  );
  const localImageKey = localMessageImage ? `${threadId}\u0000${messageId}\u0000${sourceOffset}` : null;
  const [visibleLocalImageKey, setVisibleLocalImageKey] = useState<string | null>(null);
  const approved = useExternalApproval();
  const hidden = needsExternalApproval(src, filePath, approved);
  const viewableSource = hidden ? null
    : !localMessageImage ? (filePath ? null : src)
    : messageImagePreviewUrl({ threadId: threadId!, messageId: messageId! }, sourceOffset!);
  const image = useMemo<PreviewImage | null>(() => viewableSource ? {
    src: viewableSource,
    name,
    openUrl,
    downloadUrl: localMessageImage ? viewableSource : undefined,
    downloadName: localMessageImage
      ? canonicalDownloadFilename({ fallback: name, source: filePath })
      : undefined,
    ...(size ? { size } : {}),
  } : null, [viewableSource, name, openUrl, localMessageImage, filePath, size]);
  const viewer = useViewerImage<HTMLSpanElement>(image);

  useEffect(() => {
    if (!localImageKey) return;
    const element = viewer.ref.current;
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

  const visibleSource = localMessageImage && visibleLocalImageKey !== localImageKey ? null : viewableSource;
  return (
    <span ref={viewer.ref} data-markdown-image={box.known ? "size" : "default"} className={fillsTile ? "block size-full" : "my-2 block max-w-full"} style={fillsTile ? undefined : { width: box.width }}>
      {hidden ? (
        <span style={frame} className="flex flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-transparent bg-inset px-4 text-center text-small leading-[inherit] text-ink-secondary">
          <ImageOff size={20} />
          <span>{t("attach.externalHidden")}</span>
          {!fillsTile && <LoadExternalButton sources={[src]} label={t("attach.loadImage")} />}
        </span>
      ) : filePath && !localMessageImage ? (
        <span style={fillsTile ? frame : undefined} className={cn("flex items-center gap-2 text-small leading-[inherit] text-ink-secondary", fillsTile && "justify-center rounded-xl border border-transparent bg-inset")} role="alert">
          <ImageOff size={17} /> {t("attach.imageNotHere")}
        </span>
      ) : visibleSource && image ? (
        <AttachmentThumbnail key={visibleSource} image={{ ...image, src: visibleSource }} onPreview={viewer.open} onLoaded={viewer.onLoaded} style={frame}
          fit={fillsTile ? "cover" : "contain"} className={fillsTile ? "size-full rounded-none border-0 bg-transparent" : "w-full"} label={label} eager explainRefusal={localMessageImage} />
      ) : (
        <ImageLoading name={name} style={frame} className="w-full rounded-xl border border-transparent bg-inset" />
      )}
      {openUrl && !fillsTile && (
        <TextLink look="accent" size="small" opensOutside href={openUrl} target="_blank" rel="noreferrer" className="mt-1">{t("attach.openOriginal")}</TextLink>
      )}
    </span>
  );
}
