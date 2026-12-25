import { useState, type CSSProperties } from "react";
import { Image as ImageIcon, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";

const PHOTO = { alt: "", decoding: "async", referrerPolicy: "no-referrer", draggable: false } as const;

const GROUND = { whole: "bg-[#f2f2f2]", padded: "bg-white p-2", cover: "bg-ink/[0.08]" };

export function Photo({ src, fit, missing: Missing = ImageIcon, style, className, photoClassName }: {
  src?: string;
  fit: keyof typeof GROUND;
  missing?: GlyphIcon;
  style?: CSSProperties;
  className?: string;
  photoClassName?: string;
}) {
  const [failed, setFailed] = useState<string>();
  const shown = src !== undefined && failed !== src;
  return (
    <span style={style} className={cn("relative flex shrink-0 items-center justify-center overflow-hidden", shown ? GROUND[fit] : GROUND.cover, className)}>
      {shown && fit === "whole" && <img {...PHOTO} src={src} aria-hidden="true" className="absolute inset-0 size-full scale-[1.15] object-cover blur-[16px]" />}
      {shown
        ? <img {...PHOTO} src={src} onError={() => setFailed(src)} className={cn("relative size-full", fit === "cover" ? "object-cover" : "object-contain", photoClassName)} />
        : <Missing size={18} aria-hidden="true" className="text-ink-tertiary" />}
    </span>
  );
}
