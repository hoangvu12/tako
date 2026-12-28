import type { CSSProperties } from "react";
import { Button } from "@/components/atoms/Button";
import { IconButton, IconLink } from "@/components/atoms/IconButton";
import { Check, ChevronLeft, ChevronRight, Copy, ExternalLink, Minus, Plus } from "@/icons";
import type { ViewerImage } from "@/components/organisms/attachments/MessageImages";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { placeInMessage } from "@/lib/place-in-message";
import { zoomStep } from "./image-zoom";
import type { PictureView } from "./use-picture-view";
import "./picture-viewer.css";

function ToolbarDivider() {
  return <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-ink/[0.12]" />;
}

export function ViewerToolbar({ image, index, count, inMessage, picture, copied, said, isHidden, style, onGo, onCopy }: {
  image: ViewerImage;
  index: number;
  count: number;
  inMessage: ReturnType<typeof placeInMessage>;
  picture: PictureView;
  copied: boolean;
  said: string;
  isHidden: boolean;
  style: CSSProperties;
  onGo: (next: number) => void;
  onCopy: () => void;
}) {
  const strip = count > 1;
  const isLoaded = Boolean(picture.natural);
  const zoomClass = cn(strip && "max-sm:hidden");
  const { scale } = picture.view;
  return (
    <div
      data-viewer-controls=""
      role="toolbar"
      aria-label={t("attach.imagePreview")}
      style={style}
      className={cn(
        "glass-surface absolute left-1/2 z-[1] flex h-11 max-w-[calc(100vw-24px)] -translate-x-1/2 items-center rounded-full px-1.5 text-ink transition-opacity duration-base ease-out motion-reduce:transition-none",
        isHidden ? "opacity-0 hover:opacity-100 focus-within:opacity-100" : "opacity-100",
      )}
    >
      {strip && (
        <>
          <IconButton onClick={() => onGo(index - 1)} disabled={index === 0} label={t("attach.previous")}>
            <ChevronLeft size={16} strokeWidth={1.75} className="rtl:-scale-x-100" />
          </IconButton>
          <span className="min-w-12 shrink-0 text-center text-label tabular-nums text-ink-secondary">{inMessage.count > 1 && t("attach.position", inMessage)}</span>
          <IconButton onClick={() => onGo(index + 1)} disabled={index === count - 1} label={t("attach.next")}>
            <ChevronRight size={16} strokeWidth={1.75} className="rtl:-scale-x-100" />
          </IconButton>
          <ToolbarDivider />
        </>
      )}
      <IconButton onClick={() => picture.zoomTo(zoomStep(scale, -1), undefined, true)} disabled={!isLoaded} className={zoomClass} label={t("attach.zoomOut")}>
        <Minus size={16} strokeWidth={1.75} />
      </IconButton>
      <Button look="quiet" size="row" onClick={() => picture.toggleActual()} disabled={!isLoaded} aria-label={t("attach.zoomToggle")} title={t("attach.zoomToggle")} className="min-w-16">
        <span className="tabular-nums">{`${Math.round(scale * 100)}%`}</span>
      </Button>
      <IconButton onClick={() => picture.zoomTo(zoomStep(scale, 1), undefined, true)} disabled={!isLoaded} className={zoomClass} label={t("attach.zoomIn")}>
        <Plus size={16} strokeWidth={1.75} />
      </IconButton>
      <ToolbarDivider />
      <IconButton onClick={onCopy} disabled={!isLoaded} label={t("attach.copyImage")}>
        {copied ? <Check size={16} strokeWidth={1.75} /> : <Copy size={16} strokeWidth={1.75} />}
      </IconButton>
      {image.openUrl && (
        <IconLink href={image.openUrl} target="_blank" rel="noreferrer" label={t("attach.openOriginalAria", { name: image.name })} title={t("attach.openOriginal")}>
          <ExternalLink size={16} strokeWidth={1.75} />
        </IconLink>
      )}
      <span role="status" className="sr-only">{said}</span>
    </div>
  );
}
