import { useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOpenFirstImage } from "./MessageImages";

export const ALBUM_TILE = 192;
const SHOWN = 4;

export interface AlbumSlot {
  label: string | undefined;
  fills: boolean;
}

export function ImageAlbum({ names, className, tile }: {
  names: string[];
  className?: string;
  tile: (index: number, slot: AlbumSlot) => ReactNode;
}) {
  const openFirst = useOpenFirstImage();
  const fold = useRef<HTMLDivElement>(null);
  const rest = useRef<HTMLDivElement>(null);
  const count = names.length;
  const shown = Math.min(count, SHOWN);
  const more = count - shown;
  const single = count === 1;
  return (
    <div className={cn("max-w-full", !single && "grid w-[390px] grid-cols-2 gap-1.5", className)}>
      {[
        ...names.slice(0, shown).map((name, index) => {
          const folds = more > 0 && index === SHOWN - 1;
          return (
            <div key={index} ref={folds ? fold : undefined} title={name}
              className={cn(!single && "relative overflow-hidden rounded-[12px]", !single && (count === 3 && index === 0 ? "col-span-2 aspect-[65/32]" : "aspect-square"))}>
              <div inert={folds} className={cn(!single && "size-full")}>
                {tile(index, { label: single ? undefined : t("attach.previewAria", { name }), fills: !single })}
              </div>
              {folds && (
                <button type="button" aria-label={t("attach.openRemaining", { count: more + 1 })}
                  onClick={() => openFirst((element) => Boolean(fold.current?.contains(element) || rest.current?.contains(element)))}
                  className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/50 text-[22px] font-semibold tracking-[0.01em] text-white/96 tabular-nums focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-accent/60">
                  +{more}
                </button>
              )}
            </div>
          );
        }),
        more > 0 && (
          <div key="more" ref={rest} hidden>
            {names.slice(shown).map((_, hidden) => <div key={shown + hidden}>{tile(shown + hidden, { label: undefined, fills: true })}</div>)}
          </div>
        ),
      ]}
    </div>
  );
}
