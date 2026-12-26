import { useState, type CSSProperties, type ReactNode } from "react";
import { Image as ImageIcon, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";

const PHOTO = { alt: "", decoding: "async", referrerPolicy: "no-referrer", draggable: false } as const;

const FITS = { whole: "object-contain", padded: "object-contain", cover: "object-cover" };

export function Photo({ src, fit, missing: Missing = ImageIcon, style, className, photoClassName, children }: {
  src?: string;
  fit: keyof typeof FITS;
  missing?: GlyphIcon;
  style?: CSSProperties;
  className?: string;
  photoClassName?: string;
  /** Stands in where there is no picture, in place of the `missing` icon. */
  children?: ReactNode;
}) {
  const [failed, setFailed] = useState<string>();
  const shown = src !== undefined && failed !== src;
  return (
    <span style={style} className={cn("relative flex shrink-0 items-center justify-center overflow-hidden", shown && fit === "padded" ? "bg-white p-2" : "bg-ink/[0.08]", className)}>
      {shown && fit === "whole" && <img {...PHOTO} src={src} aria-hidden="true" className="absolute inset-0 size-full scale-[1.15] object-cover blur-[16px]" />}
      {shown
        ? <img {...PHOTO} src={src} onError={() => setFailed(src)} className={cn("relative size-full", FITS[fit], photoClassName)} />
        : children ?? <Missing size={18} aria-hidden="true" className="text-ink-tertiary" />}
    </span>
  );
}
