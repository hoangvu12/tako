import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { AVATAR_ZOOM_MAX, AVATAR_ZOOM_MIN } from "../../../../../packages/shared/bot-avatar";
import { Minus, Plus } from "@/icons";
import { IconButton } from "@/components/atoms/IconButton";
import { Slider } from "@/components/atoms/Slider";
import { usePictureDrag } from "./picture-drag";
import { framingOnPicture, keptSquare, type PhotoFraming, type ProfilePhoto } from "./profile-photo";

const STAGE_WINDOW = 0.93;
const ZOOM_BUTTON_STEP = 0.2;

export function FramedPicture({ picture, framing, span }: ProfilePhoto & { span: number }) {
  const { left, top, side } = keptSquare(picture, framing);
  const percent = (pixels: number) => (pixels / side) * span * 100;
  const inset = (1 - span) * 50;
  return (
    <img src={picture.src} alt="" draggable={false} className="pointer-events-none absolute max-w-none"
      style={{ width: `${percent(picture.naturalWidth)}%`, height: `${percent(picture.naturalHeight)}%`, left: `${inset - percent(left)}%`, top: `${inset - percent(top)}%` }} />
  );
}

export function PhotoStep({ picture, framing, onFrame, problem }: ProfilePhoto & { onFrame: (framing: PhotoFraming) => void; problem?: LocaleKey | null }) {
  const frame = (next: PhotoFraming) => onFrame(framingOnPicture(picture, next));
  const { side } = keptSquare(picture, framing);
  const zoomBy = (step: number) => frame({ ...framing, zoom: framing.zoom + step });
  const drag = usePictureDrag({
    focus: framing,
    onMove: (from, dragged) => frame({
      ...framing,
      x: from.x - (dragged.x / STAGE_WINDOW) * (side / picture.naturalWidth),
      y: from.y - (dragged.y / STAGE_WINDOW) * (side / picture.naturalHeight),
    }),
    onZoomBy: zoomBy,
  });
  return (
    <div className="mx-auto flex w-full max-w-[300px] flex-col gap-3.5">
      <div {...drag} data-photo-stage="" className="relative aspect-square w-full cursor-grab touch-none select-none overflow-hidden rounded-[12px] bg-ink/25 active:cursor-grabbing">
        <FramedPicture picture={picture} framing={framing} span={STAGE_WINDOW} />
        <div aria-hidden="true" style={{ inset: `${(1 - STAGE_WINDOW) * 50}%` }}
          className="pointer-events-none absolute rounded-full shadow-[0_0_0_1.5px_rgb(255_255_255/0.85),0_0_0_300px_color-mix(in_srgb,var(--color-app)_72%,transparent)]" />
      </div>
      <div className="flex items-center gap-1.5">
        <IconButton size="tight" label={t("mermaid.zoomOut")} disabled={framing.zoom <= AVATAR_ZOOM_MIN} onClick={() => zoomBy(-ZOOM_BUTTON_STEP)}><Minus size={16} /></IconButton>
        <Slider value={framing.zoom} onValueChange={(zoom) => frame({ ...framing, zoom })} min={AVATAR_ZOOM_MIN} max={AVATAR_ZOOM_MAX} step={0.01}
          label={t("settings.profile.avatar.zoom")} valueText={(zoom) => `${Math.round(zoom * 100)}%`} className="flex-1" />
        <IconButton size="tight" label={t("mermaid.zoomIn")} disabled={framing.zoom >= AVATAR_ZOOM_MAX} onClick={() => zoomBy(ZOOM_BUTTON_STEP)}><Plus size={16} /></IconButton>
      </div>
      <p role={problem ? "alert" : undefined} className={cn("m-0 text-center text-[12px] leading-4", problem ? "text-danger" : "text-ink-secondary")}>{t(problem ?? "settings.profile.avatar.dragHint")}</p>
    </div>
  );
}
