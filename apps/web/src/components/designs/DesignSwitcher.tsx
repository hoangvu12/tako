import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { DesignSummary } from "../../../../../packages/shared/design/design";
import { Check, ChevronDown } from "../../icons";
import { menuKeyDown } from "../ConversationSwitcher";
import { ELEVATED_FLOAT, ELEVATED_HOVER } from "../elevated";
import { MENU_ROW, MENU_SHEET } from "../menu-recipe";
import { useMenuMotion } from "../MenuMotion";
import { useDesigns } from "./design-list";
import { openCanvas, type CanvasTarget } from "./open-canvas";

export function DesignSwitcher({ target, name }: { target: CanvasTarget; name: string }) {
  const read = useDesigns(target.botId);
  const designs = Array.isArray(read) ? read : [];
  const shown = designs.find(({ id }) => id === target.designId)?.name ?? name;
  const canSwitch = designs.some(({ id }) => id !== target.designId);
  const [open, setOpen] = useState(false);
  const around = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) button.current?.focus();
  }, []);
  const pick = ({ id, name, revision }: DesignSummary) => {
    close(true);
    if (id !== target.designId) openCanvas({ ...target, designId: id, name, revision, screensToShowFirst: [] });
  };
  return (
    <div ref={around} className="pointer-events-auto relative flex min-w-0">
      <button
        ref={button}
        type="button"
        data-canvas-name
        disabled={!canSwitch}
        onClick={() => setOpen(!open)}
        aria-label={canSwitch ? t("design.switcher.open", { name: shown }) : undefined}
        aria-haspopup={canSwitch ? "menu" : undefined}
        aria-expanded={canSwitch ? open : undefined}
        className={cn("relative flex h-9 min-w-0 items-center rounded-full ps-4 text-[14px] font-medium leading-5 transition-[padding] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none", ELEVATED_FLOAT, canSwitch ? cn("cursor-pointer pe-9", ELEVATED_HOVER) : "pe-4")}
      >
        <span dir="auto" data-tip-clipped={open ? "" : shown} className="min-w-0 truncate">{shown}</span>
        <ChevronDown size={16} aria-hidden="true" className={cn("absolute end-3 text-ink-secondary transition-opacity duration-150", !canSwitch && "opacity-0")} />
      </button>
      <SwitcherMenu designs={designs} current={target.designId} open={open && canSwitch} around={around} onClose={close} onPick={pick} />
    </div>
  );
}

function SwitcherMenu({ designs, current, open, around, onClose, onPick }: {
  designs: DesignSummary[];
  current: string;
  open: boolean;
  around: RefObject<HTMLElement | null>;
  onClose: (restoreFocus: boolean) => void;
  onPick: (design: DesignSummary) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const motion = useMenuMotion(open);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !around.current?.contains(event.target)) onClose(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    (menu.current?.querySelector<HTMLElement>("[aria-checked=true]") ?? menu.current?.querySelector<HTMLElement>("[role=menuitemradio]"))?.focus();
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open, around, onClose]);
  if (!motion.shown) return null;
  return (
    <div
      ref={menu}
      role="menu"
      data-design-switcher
      aria-label={t("design.switcher.menu")}
      onKeyDown={(event) => menuKeyDown(event, onClose)}
      className={cn("absolute start-0 top-full mt-1.5 max-h-[min(380px,70dvh)] w-max min-w-[200px] max-w-[min(320px,calc(100vw-24px))] overflow-y-auto overscroll-contain", MENU_SHEET, motion.className)}
      {...motion.exitProps}
    >
      {designs.map((design) => (
        <button key={design.id} type="button" role="menuitemradio" aria-checked={design.id === current} onClick={() => onPick(design)} className={cn(MENU_ROW, "focus-visible:outline-none")}>
          <span dir="auto" data-tip-clipped={design.name} className="min-w-0 flex-1 truncate">{design.name}</span>
          <span className="flex w-3.5 shrink-0">{design.id === current && <Check size={14} aria-hidden="true" />}</span>
        </button>
      ))}
    </div>
  );
}
