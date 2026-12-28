import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { useMotionReduced } from "@/components/molecules/SheetMotion";

const FADE_MS = 200;

export function CanvasCover({ canDraw }: { canDraw: boolean }) {
  const reduced = useMotionReduced();
  const [isGone, setGone] = useState(false);
  useEffect(() => {
    if (!canDraw) return;
    const gone = setTimeout(() => setGone(true), reduced ? 0 : FADE_MS);
    return () => clearTimeout(gone);
  }, [canDraw, reduced]);
  if (isGone) return null;
  return <div aria-hidden="true" data-canvas-cover className={cn("pointer-events-none absolute inset-0 bg-canvas", !reduced && "transition-opacity duration-base ease-out", canDraw && "opacity-0")} />;
}
