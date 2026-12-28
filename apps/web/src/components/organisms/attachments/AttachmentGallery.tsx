import { useMemo, useState, type ComponentProps } from "react";
import { Button } from "@/components/atoms/Button";
import { cn } from "@/lib/cn";
import type { TranscriptImageAttachment } from "@/lib/composer-attachments";
import { t } from "@/lib/i18n";
import { knownImageSize, rememberImageSize, reservedAspect, type MediaSize } from "@/lib/image-cache";
import { AttachedFileChip } from "./AttachedFileChip";
import { AttachmentThumbnail, previewImage, type PreviewImage } from "./AttachmentThumbnail";
import { AudioAttachment } from "./AudioAttachment";
import { ALBUM_TILE, ImageAlbum } from "./ImageAlbum";
import type { MessageAttachmentContext } from "./message-file";
import { fileIdentity, isAudioAttachment, isVideoAttachment, type GalleryFile } from "./message-files";
import { MessageImageViewer, useViewerImage } from "./MessageImages";
import { VideoAttachment } from "./VideoAttachment";

type GalleryItem = { key: string } & (
  | { kind: "image"; image: PreviewImage }
  | { kind: "video" | "audio" | "file"; file: GalleryFile }
);

export function AttachmentGallery({ images = [], files = [], message, media, eager = false, align = "start", className }: {
  images?: TranscriptImageAttachment[];
  files?: GalleryFile[];
  message: MessageAttachmentContext;
  media?: Readonly<Record<string, MediaSize>>;
  eager?: boolean;
  align?: "start" | "end";
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const items = useMemo(() => {
    const seen = new Set<string>();
    const result: GalleryItem[] = [];
    for (const reference of images) {
      const key = fileIdentity(reference.path);
      if (seen.has(key)) continue;
      seen.add(key);
      const image = reference.private ? previewImage(reference.path, reference.name, media) : null;
      if (image) result.push({ key, kind: "image", image });
      else result.push({ key, kind: "file", file: reference });
    }
    for (const file of files) {
      const key = fileIdentity(file.path);
      if (seen.has(key)) continue;
      seen.add(key);
      const trusted = Boolean(file.private || file.linked);
      result.push({ key, kind: trusted && isVideoAttachment(file.path) ? "video" : trusted && isAudioAttachment(file.path) ? "audio" : "file", file });
    }
    return result;
  }, [images, files, media]);
  if (!items.length) return null;
  const albumImages = items.flatMap((item) => item.kind === "image" ? [item.image] : []);
  const listed = items.filter((item) => item.kind !== "image");
  const limit = albumImages.length ? 3 : 4;
  const shown = expanded ? listed : listed.slice(0, limit);
  const videos = shown.filter((item) => item.kind === "video");
  const documents = shown.filter((item) => item.kind === "file" || item.kind === "audio");
  const label = items.length === 1 ? t("attach.gallerySingle") : t("attach.galleryCount", { count: items.length });
  const album = albumImages.length > 0 && (
    <ImageAlbum names={albumImages.map((image) => image.name)} tile={(index, slot) => {
      const image = albumImages[index]!;
      return slot.fills
        ? <ViewerThumbnail key={image.src} image={image} eager={eager} label={slot.label} fit="cover" className="size-full rounded-none border-0 bg-transparent" />
        : <SingleImage key={image.src} image={image} eager={eager} />;
    }} />
  );

  return (
    <MessageImageViewer>
      <section aria-label={label} className={cn("flex w-full max-w-full flex-col gap-3 text-left whitespace-normal", align === "end" ? "items-end" : "items-start", className)}>
        {album}
        {videos.map((item) => item.kind === "video" ? (
          <div key={item.key} className="w-[min(34rem,70vw)] max-w-full"><VideoAttachment key={`${message.threadId}:${message.messageId}:${item.key}`} file={item.file} message={message} /></div>
        ) : null)}
        {documents.map((item) => item.kind === "audio"
          ? <AudioAttachment key={`${message.threadId}:${message.messageId}:${item.key}`} file={item.file} message={message} />
          : item.kind === "file" && <AttachedFileChip key={item.key} file={item.file} linked={item.file.linked} message={message} card />)}
        {listed.length > limit && (
          <Button look="quiet" size="row" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
            {expanded ? t("attach.showLess") : t("attach.showMore", { count: listed.length - limit })}
          </Button>
        )}
      </section>
    </MessageImageViewer>
  );
}

function ViewerThumbnail({ image, ...rest }: Omit<ComponentProps<typeof AttachmentThumbnail>, "onPreview">) {
  const viewer = useViewerImage<HTMLSpanElement>(image);
  return <span ref={viewer.ref} className="contents"><AttachmentThumbnail image={image} onPreview={viewer.open} onLoaded={viewer.onLoaded} onSize={(size) => rememberImageSize(image.src, size)} {...rest} /></span>;
}

function SingleImage({ image, eager }: { image: PreviewImage; eager: boolean }) {
  const [box] = useState(() => reservedAspect(image.size ?? knownImageSize(image.src)));
  return (
    <div className="max-w-full" style={{ width: Math.round(ALBUM_TILE * box.ratio) }}>
      <ViewerThumbnail image={image} eager={eager} fit="cover" className="rounded-[12px] border-0" />
    </div>
  );
}
