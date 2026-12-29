import { useState, type CSSProperties, type ReactNode } from "react";
import { ImageOff, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";

const PHOTO = { decoding: "async", referrerPolicy: "no-referrer", draggable: false } as const;

const FITS = { whole: "object-contain", padded: "object-contain", cover: "object-cover" };

export function Photo({ src, alt = "", fit, missing: Missing = ImageOff, style, className, photoClassName, fallback }: {
  src?: string;
  alt?: string;
  fit: keyof typeof FITS;
  missing?: GlyphIcon;
  style?: CSSProperties;
  className?: string;
  photoClassName?: string;
  fallback?: ReactNode;
}) {
  const [failed, setFailed] = useState<string>();
  const [loaded, setLoaded] = useState<string>();
  const shown = src !== undefined && failed !== src;
  return (
    <span style={style} className={cn("relative flex shrink-0 items-center justify-center overflow-hidden", shown && fit === "padded" ? cn("p-2", loaded === src && "bg-white") : "bg-field", className)}>
      {shown && fit === "whole" && <img {...PHOTO} src={src} alt="" aria-hidden="true" className="absolute inset-0 size-full scale-[1.15] object-cover blur-[16px]" />}
      {shown
        ? <img {...PHOTO} src={src} alt={alt} onLoad={() => setLoaded(src)} onError={() => setFailed(src)} className={cn("relative size-full", FITS[fit], photoClassName)} />
        : fallback ?? <Missing size={18} aria-hidden="true" className="text-ink-tertiary" />}
    </span>
  );
}
