import { useCallback, useState, type ReactNode, type Ref, type UIEvent } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { X } from "../../icons";
import { BackGlyph, RoundButton } from "../RoundButton";
import type { SheetProps } from "./sheet-props";

export function SheetHeader({ title, back, onClose, trailing, className }: Pick<SheetProps, "title" | "back" | "onClose" | "trailing"> & { className: string }) {
  return (
    <div className={cn("flex min-h-[52px] shrink-0 items-center gap-3 px-4 pb-2", className)}>
      {back && <RoundButton label={t("mobile.sheet.back")} onClick={back}><BackGlyph /></RoundButton>}
      <div className={cn("min-w-0 flex-1 text-title font-semibold text-ink", typeof title === "string" ? "line-clamp-2 wrap-anywhere" : "truncate", !back && "ps-1")}>{title}</div>
      {trailing}
      {!back && <RoundButton label={t("mobile.sheet.close")} onClick={onClose}><X size={18} /></RoundButton>}
    </div>
  );
}

export function useScrolledUnderBar() {
  const [scrolled, setScrolled] = useState(false);
  const onScrollCapture = (event: UIEvent<HTMLElement>) => {
    const area = event.target as HTMLElement;
    if (area.scrollHeight > area.clientHeight + 1) setScrolled(area.scrollTop > 2);
  };
  const startAtTop = useCallback(() => setScrolled(false), []);
  return { scrolled, onScrollCapture, startAtTop };
}

export function BarEdge({ scrolled }: { scrolled: boolean }) {
  return <div aria-hidden className={cn("mobile-edge mobile-sheet-edge pointer-events-none absolute inset-x-0 top-0 z-50 h-[calc(var(--m-safe-top)+20px)] transition-opacity duration-150", scrolled ? "opacity-100" : "opacity-0")} />;
}

const UNDER_BAR = "pt-[max(var(--m-safe-top),16px)]";

export function SheetBody({ ref, underBar, hugs = false, className, children }: {
  ref?: Ref<HTMLDivElement>;
  underBar: boolean;
  hugs?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div ref={ref} className={cn("mobile-sheet-body relative min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain pb-[max(var(--m-safe-bottom),16px)]", !hugs && "flex-1", underBar && UNDER_BAR, className)}>
      {children}
    </div>
  );
}

export function PushBody({ flush, underBar, className, children }: { flush: boolean; underBar: boolean; className?: string; children: ReactNode }) {
  if (!flush) return <SheetBody underBar={underBar} className={className}>{children}</SheetBody>;
  return <div className={cn("relative flex min-h-0 flex-1 flex-col overflow-hidden pb-[var(--m-safe-bottom)]", underBar && UNDER_BAR, className)}>{children}</div>;
}
