import { useEffect, useState, type CSSProperties } from "react";
import { Image as ImageIcon, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";

const PHOTO = { alt: "", decoding: "async", referrerPolicy: "no-referrer", draggable: false } as const;

const SAMPLE = 48;
const SAME_COLOUR = 10;
const SOLID_SHARE = 0.9;
const grounds = new Map<string, string | null>();

async function solidGround(src: string): Promise<string | null> {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.referrerPolicy = "no-referrer";
  image.src = src;
  try { await image.decode(); } catch { return null; }
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SAMPLE;
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0, SAMPLE, SAMPLE);
  const { data } = pen.getImageData(0, 0, SAMPLE, SAMPLE);
  const edge: number[][] = [];
  for (let step = 0; step < SAMPLE; step++) {
    for (const [x, y] of [[step, 0], [step, SAMPLE - 1], [0, step], [SAMPLE - 1, step]] as const) edge.push([...data.subarray((y * SAMPLE + x) * 4, (y * SAMPLE + x) * 4 + 4)]);
  }
  const opaque = edge.filter((pixel) => pixel[3]! > 240);
  if (opaque.length < edge.length * SOLID_SHARE) return null;
  const middle = [0, 1, 2].map((channel) => opaque.map((pixel) => pixel[channel]!).sort((a, b) => a - b)[opaque.length >> 1]!);
  const alike = opaque.filter((pixel) => middle.every((value, channel) => Math.abs(pixel[channel]! - value) <= SAME_COLOUR));
  return alike.length < edge.length * SOLID_SHARE ? null : `rgb(${middle.join(" ")})`;
}

export function Photo({ src, fit, missing: Missing = ImageIcon, style, className, photoClassName }: { src?: string; fit: "whole" | "cover"; missing?: GlyphIcon; style?: CSSProperties; className?: string; photoClassName?: string }) {
  const [failed, setFailed] = useState<string>();
  const [, repaint] = useState(0);
  const shown = src !== undefined && failed !== src;
  const plated = shown && fit === "whole";
  useEffect(() => {
    if (!plated || grounds.has(src)) return;
    let live = true;
    void solidGround(src).then((ground) => {
      grounds.set(src, ground);
      if (live) repaint((count) => count + 1);
    });
    return () => { live = false; };
  }, [plated, src]);
  return (
    <span style={{ ...style, backgroundColor: plated ? grounds.get(src) ?? undefined : undefined }}
      className={cn("relative flex shrink-0 items-center justify-center overflow-hidden", plated ? "bg-[#f2f2f2]" : "bg-ink/[0.08]", className)}>
      {shown
        ? <img {...PHOTO} src={src} onError={() => setFailed(src)} className={cn("size-full", fit === "whole" ? "object-contain" : "object-cover", photoClassName)} />
        : <Missing size={18} aria-hidden="true" className="text-ink-tertiary" />}
    </span>
  );
}
