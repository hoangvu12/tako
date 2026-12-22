import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { ELEVATED_FLOAT } from "../elevated";
import type { CanvasTarget } from "./open-canvas";

const SHOWN_MS = 6000;
const FADE_MS = 200;

export function GoneScreens({ target, screens }: { target: CanvasTarget; screens: ReadonlyMap<string, unknown> }) {
  const [said, setSaid] = useState<{ target: CanvasTarget; names: string[]; isFading: boolean } | null>(null);
  if (said?.target !== target) setSaid({ target, names: target.screensToShowFirst.filter(({ id }) => !screens.has(id)).map(({ name }) => name), isFading: false });
  useEffect(() => {
    const fading = setTimeout(() => setSaid((now) => now && { ...now, isFading: true }), SHOWN_MS);
    const over = setTimeout(() => setSaid((now) => now && { ...now, names: [] }), SHOWN_MS + FADE_MS);
    return () => { clearTimeout(fading); clearTimeout(over); };
  }, [target]);
  if (!said?.names.length) return null;
  const { names, isFading } = said;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-16 z-10 flex justify-center px-3">
      <p role="status" data-canvas-gone-screens dir="auto" className={cn("m-0 max-w-full truncate rounded-full px-4 text-[13px] leading-9 text-ink-secondary", ELEVATED_FLOAT, "animate-fade-in transition-opacity duration-200", isFading && "opacity-0")}>
        {names.length === 1 ? t("design.canvas.screenGone", { name: names[0]! }) : t("design.canvas.screensGone", { count: names.length })}
      </p>
    </div>
  );
}
