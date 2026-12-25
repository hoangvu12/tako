import { useState } from "react";
import { Image as ImageIcon, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";

const PHOTO = { alt: "", decoding: "async", referrerPolicy: "no-referrer", draggable: false } as const;

const BARS = {
  ends: [["inset-x-0 top-0 h-1/2", "origin-top scale-y-[40]"], ["inset-x-0 bottom-0 h-1/2", "origin-bottom scale-y-[40]"]],
  sides: [["inset-y-0 left-0 w-1/2", "origin-left scale-x-[40]"], ["inset-y-0 right-0 w-1/2", "origin-right scale-x-[40]"]],
} as const;

/** A photo in a box that keeps its size. `whole` shows all of it and carries its outermost edge out to the box, so a photo on its own ground fills the box with that ground; `cover` fills the box and may cut the photo. */
export function Photo({ src, fit, missing: Missing = ImageIcon, className, photoClassName }: { src?: string; fit: "whole" | "cover"; missing?: GlyphIcon; className?: string; photoClassName?: string }) {
  const [failed, setFailed] = useState(false);
  const [bars, setBars] = useState<keyof typeof BARS>();
  const shown = src !== undefined && !failed;
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center overflow-hidden", shown && fit === "whole" ? "bg-[#f2f2f2]" : "bg-ink/[0.08]", className)}>
      {shown ? <>
        {bars && BARS[bars].map(([half, stretch]) => (
          <span key={half} aria-hidden="true" className={cn("absolute overflow-hidden", half)}><img {...PHOTO} src={src} className={cn("size-full", stretch)} /></span>
        ))}
        <img {...PHOTO} src={src} onError={() => setFailed(true)}
          onLoad={fit === "whole" ? ({ currentTarget: photo }) => setBars(photo.naturalWidth * photo.clientHeight > photo.naturalHeight * photo.clientWidth ? "ends" : "sides") : undefined}
          className={cn("relative size-full", fit === "whole" ? "object-contain" : "object-cover", photoClassName)} />
      </> : <Missing size={18} aria-hidden="true" className="text-ink-tertiary" />}
    </span>
  );
}
