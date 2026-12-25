import { useState } from "react";
import { Image as ImageIcon, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";

const PHOTO = { alt: "", decoding: "async", referrerPolicy: "no-referrer", draggable: false } as const;

/** A photo in a box that keeps its size. `whole` shows all of it on a plate in its own corner colour; `cover` fills the box. */
export function Photo({ src, fit, missing: Missing = ImageIcon, className, photoClassName }: { src?: string; fit: "whole" | "cover"; missing?: GlyphIcon; className?: string; photoClassName?: string }) {
  const [failed, setFailed] = useState(false);
  const shown = src !== undefined && !failed;
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center overflow-hidden", shown && fit === "whole" ? "bg-[#f2f2f2]" : "bg-ink/[0.08]", className)}>
      {shown ? <>
        {fit === "whole" && <img {...PHOTO} src={src} aria-hidden="true" className="absolute start-0 top-0 size-full origin-top-left scale-[40] rtl:origin-top-right" />}
        <img {...PHOTO} src={src} onError={() => setFailed(true)} className={cn("relative size-full", fit === "whole" ? "object-contain" : "object-cover", photoClassName)} />
      </> : <Missing size={18} aria-hidden="true" className="text-ink-tertiary" />}
    </span>
  );
}
