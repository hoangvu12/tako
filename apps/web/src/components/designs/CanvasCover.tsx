import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useElapsed } from "@/lib/app-loading";
import { cn } from "@/lib/cn";
import { useMotionReduced } from "../ui/SheetMotion";
import { forgetOldLook, useOpenCanvas } from "./open-canvas";

const FADE_MS = 200;
const OLD_LOOK_STAYS_MS = 1000;

export function CanvasCover({ canDraw }: { canDraw: boolean }) {
  const oldLook = useOpenCanvas()?.oldLook;
  const reduced = useMotionReduced();
  const isSlow = useElapsed(OLD_LOOK_STAYS_MS);
  const place = useRef<HTMLDivElement>(null);
  const [isGone, setGone] = useState(false);
  useLayoutEffect(() => { if (oldLook) place.current?.replaceChildren(oldLook); }, [oldLook]);
  useEffect(() => {
    if (!canDraw) return;
    const gone = setTimeout(() => { setGone(true); forgetOldLook(); }, reduced ? 0 : FADE_MS);
    return () => clearTimeout(gone);
  }, [canDraw, reduced]);
  if (isGone) return null;
  const fades = !reduced && "transition-opacity duration-200 ease-out";
  return (
    <div aria-hidden="true" inert data-canvas-cover className={cn("pointer-events-none absolute inset-0 isolate bg-canvas", fades, canDraw && "opacity-0")}>
      <div ref={place} className={cn("flex size-full", fades, isSlow && "opacity-0")} />
    </div>
  );
}
