import { memo, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { PhoneImage } from "@/lib/phone-bridge";
import { Pressable } from "@/components/atoms/Pressable";
import { useMotionReduced } from "@/components/molecules/SheetMotion";

const keyOf = (image: PhoneImage, index: number) => `${image.id ?? index}:${image.src}`;

export const ViewerStrip = memo(function ViewerStrip({ images, index, onPick }: { images: readonly PhoneImage[]; index: number; onPick: (index: number) => void }) {
  const strip = useRef<HTMLDivElement>(null);
  const centred = useRef<string | null>(null);
  const reduced = useMotionReduced();
  const current = images[index]!;
  const currentKey = keyOf(current, index);
  useLayoutEffect(() => {
    const thumb = strip.current?.children[index];
    if (!(thumb instanceof HTMLElement)) return;
    const moved = centred.current !== null && centred.current !== currentKey;
    centred.current = currentKey;
    thumb.scrollIntoView({ inline: "center", block: "nearest", behavior: moved && !reduced ? "smooth" : "instant" });
    if (strip.current?.contains(document.activeElement)) thumb.focus({ preventScroll: true });
  }, [index, currentKey, reduced]);
  return (
    <div ref={strip} data-viewer-strip="" className="flex max-w-full gap-1 overflow-x-auto p-0.5 [scrollbar-width:none]">
      {images.map((image, at) => (
        <Pressable
          key={keyOf(image, at)}
          tabIndex={at === index ? 0 : -1}
          onClick={() => onPick(at)}
          aria-label={t("attach.viewMedia", { index: at + 1, count: images.length })}
          aria-current={at === index || undefined}
          className={cn(
            "relative size-14 shrink-0 overflow-hidden rounded-square transition-opacity duration-[120ms] ease-out",
            image.messageId !== current.messageId && "opacity-35 ready:hover:opacity-70 keyboard:opacity-100",
          )}
        >
          <img src={image.src} alt="" loading="lazy" decoding="async" draggable={false} className="size-full object-cover" />
          {at === index && <span aria-hidden="true" className="absolute inset-0 rounded-square border-2 border-current" />}
        </Pressable>
      ))}
    </div>
  );
});
