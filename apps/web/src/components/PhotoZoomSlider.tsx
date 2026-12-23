import { type CSSProperties } from "react";

import { AVATAR_ZOOM_MAX, AVATAR_ZOOM_MIN } from "../../../../packages/shared/bot-avatar";

export function PhotoZoomSlider({ zoom, label, onZoom, disabled, autoFocus }: {
  zoom: number;
  label: string;
  onZoom: (zoom: number) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const filled = (zoom - AVATAR_ZOOM_MIN) / (AVATAR_ZOOM_MAX - AVATAR_ZOOM_MIN);
  return (
    <input type="range" className="photo-zoom" style={{ "--filled": filled } as CSSProperties} aria-label={label} aria-valuetext={`${Math.round(zoom * 100)}%`}
      min={AVATAR_ZOOM_MIN} max={AVATAR_ZOOM_MAX} step={0.01} value={zoom} disabled={disabled} autoFocus={autoFocus}
      onChange={(event) => onZoom(Number(event.target.value))} />
  );
}
