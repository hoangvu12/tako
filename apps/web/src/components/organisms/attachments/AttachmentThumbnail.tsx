import { useState } from "react";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { ImageLoading } from "@/components/organisms/attachments/ImageLoading";
import { Pressable } from "@/components/atoms/Pressable";
import { ImageOff, RotateCcw } from "@/icons";
import { cn } from "@/lib/cn";
import { attachmentBasename, attachmentImageUrl } from "@/lib/composer-attachments";
import { canonicalDownloadFilename } from "@/lib/download-filename";
import { t } from "@/lib/i18n";
import { imageReady, knownImageSize, noteImageLoaded, reservedAspect, type MediaSize } from "@/lib/image-cache";
import { messageImageOutsideWorkspace } from "./message-file";

export interface PreviewImage {
  src: string;
  name: string;
  downloadUrl?: string;
  downloadName?: string;
  openUrl?: string;
  path?: string;
  size?: MediaSize;
}

/** Security: model text never turns an arbitrary local path into a browser request; transcript paths resolve through attachmentImageUrl. */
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

export function AttachmentThumbnail({
  image,
  onPreview,
  className,
  eager = false,
  explainRefusal = false,
  label,
  onSize,
  onLoaded,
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
  onLoaded?: (loaded: boolean) => void;
  fit?: "cover" | "contain";
  style?: React.CSSProperties;
}) {
  const [warm] = useState(() => imageReady(image.src));
  const [state, setState] = useState<"loading" | "ready" | "failed">(warm ? "ready" : "loading");
  const [attempt, setAttempt] = useState(0);
  const [outsideWorkspace, setOutsideWorkspace] = useState(false);
  const [box] = useState(() => reservedAspect(image.size ?? knownImageSize(image.src)));
  const retry = (event: React.SyntheticEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setState("loading");
    setAttempt((value) => value + 1);
  };

  return (
    <span
      style={{ aspectRatio: String(box.ratio), ...style }}
      data-reserved={box.known ? "size" : "default"}
      className={cn("group/image relative block min-w-0 overflow-hidden rounded-xl border border-transparent bg-inset", className)}
    >
      {state === "loading" && <ImageLoading name={image.name} className="absolute inset-0 bg-raised/65" />}
      {state === "failed" ? (
        <span className="@container absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center text-ink-secondary" role="alert">
          <ImageOff size={22} />
          {outsideWorkspace ? (
            <span className="max-w-full text-small leading-[inherit]">{t("attach.imageOutsideWorkspace")}</span>
          ) : (
            <span className="max-w-full truncate text-small leading-[inherit] @max-[136px]:sr-only">{t("attach.imageUnavailable")}</span>
          )}
          {!outsideWorkspace && <>
            <Button size="row" icon={<RotateCcw />} onClick={retry} aria-label={t("attach.retryAria", { name: image.name })} className="@max-[136px]:hidden">{t("common.tryAgain")}</Button>
            <IconButton look="filled" size="row" label={t("attach.retryAria", { name: image.name })} onClick={retry} className="hidden @max-[136px]:inline-flex"><RotateCcw size={14} /></IconButton>
          </>}
        </span>
      ) : (
        <Pressable
          disabled={state !== "ready"}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onPreview();
          }}
          className="absolute inset-0 block size-full text-start transition-[filter] duration-[160ms] ease-[ease] ready:hover:brightness-[1.04]"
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
              onLoaded?.(true);
            }}
            onError={() => {
              setState("failed");
              onLoaded?.(false);
              if (explainRefusal) void messageImageOutsideWorkspace(image.src).then(setOutsideWorkspace);
            }}
            className={cn(
              "block size-full transition-opacity duration-[180ms] ease-[ease]",
              (fit ?? (box.known ? "cover" : "contain")) === "cover" ? "object-cover" : "object-contain",
              state === "ready" ? "opacity-100" : "opacity-0",
            )}
          />
        </Pressable>
      )}
    </span>
  );
}
