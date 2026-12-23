import { useEffect, useRef } from "react";
import { ChevronDown, LoaderCircle, Pencil, Trash2 } from "../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useMenuMotion } from "./MenuMotion";
import { MENU_SHEET } from "./menu-recipe";
import type { PictureMarks } from "./PictureMarking";

export const VIEWER_ROUND = "flex size-9 shrink-0 items-center justify-center rounded-full bg-composer text-ink inset-ring-[0.5px] inset-ring-ink/[0.08] transition-colors duration-[120ms] ease-out hover:bg-[color-mix(in_srgb,var(--color-composer),var(--color-ink)_8%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:text-ink/35";
export const CENTRED_LABEL = "[text-box:trim-both_cap_alphabetic]";
const SEND_PART = "flex items-center bg-accent transition-[filter] duration-[120ms] ease-out not-aria-disabled:hover:brightness-110 focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-accent-ink";

function EditList({ marks }: { marks: PictureMarks }) {
  const { edits } = marks;
  return (
    <>
      <div className="flex min-h-6 shrink-0 items-center justify-between ps-2 pt-0.5 pb-1 text-[12px] leading-4 text-ink-secondary">
        <span>{t(edits.length === 1 ? "attach.markUp.count.one" : "attach.markUp.count.many", { count: edits.length })}</span>
        <button type="button" onClick={marks.clear} className="rounded-full px-2 py-1 hover:bg-menu-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{t("attach.markUp.clear")}</button>
      </div>
      {edits.map((edit) => (
        <div key={edit.ids[0]} className="flex min-h-8 shrink-0 items-center rounded-[10px] pe-[5px] hover:bg-menu-hover focus-within:bg-menu-hover">
          {edit.kind === "drawing" ? (
            <span className="flex min-w-0 flex-1 items-center gap-[9px] px-1.5">
              <span className="flex size-[18px] shrink-0 items-center justify-center" style={{ color: edit.colour }}><Pencil size={12} /></span>
              <span className={cn("truncate py-2", CENTRED_LABEL)}>{t("attach.markUp.drawing")}</span>
            </span>
          ) : (
            <button type="button" onClick={() => marks.openNote(edit.mark)} className="flex min-h-8 min-w-0 flex-1 items-center gap-[9px] rounded-[10px] px-1.5 text-start focus-visible:outline-none">
              <span className="flex size-[18px] shrink-0 items-center justify-center rounded-[5px] text-[12px] font-semibold tabular-nums text-white" style={{ backgroundColor: edit.mark.colour }}><span className={CENTRED_LABEL}>{edit.number}</span></span>
              <span dir="auto" className={cn("truncate py-2", CENTRED_LABEL)}>{edit.mark.note}</span>
            </button>
          )}
          <button type="button" onClick={() => marks.remove(edit.ids)} aria-label={t("attach.markUp.remove")} title={t("attach.markUp.remove")}
            className="flex size-5 shrink-0 items-center justify-center rounded-full text-danger hover:bg-danger/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
            <Trash2 size={12} />
          </button>
        </div>
      ))}
    </>
  );
}

export function PictureMarkActions({ marks, ready }: { marks: PictureMarks; ready: boolean }) {
  const { edits, listed, setListed, sending } = marks;
  const group = useRef<HTMLDivElement>(null);
  const menu = useMenuMotion(listed && !sending);
  useEffect(() => {
    if (!listed) return;
    const close = (event: Event) => {
      if (!(event.target instanceof Node && group.current?.contains(event.target))) setListed(false);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [listed, setListed]);
  if (edits.length === 0) {
    const label = t(marks.drawing ? "attach.markUp.done" : "attach.markUp");
    return (
      <button type="button" onClick={marks.toggleDrawing} disabled={!ready} aria-pressed={marks.drawing} aria-label={label} title={label}
        className={cn(VIEWER_ROUND, marks.drawing && "bg-accent/[0.14] text-accent-text inset-ring-transparent hover:bg-accent/[0.2]")}>
        <Pencil size={16} />
      </button>
    );
  }
  return (
    <div ref={group} className="relative">
      <div className="flex h-9 overflow-hidden rounded-full text-[14px] font-medium leading-5 text-accent-ink">
        <button type="button" onClick={marks.send} aria-disabled={sending} className={cn(SEND_PART, "gap-1.5 rounded-s-full px-2")}>
          {sending
            ? <LoaderCircle size={20} className="animate-spin" />
            : <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-ink/[0.24] px-1.5 text-[12px] font-semibold tabular-nums"><span className={CENTRED_LABEL}>{edits.length}</span></span>}
          <span className={CENTRED_LABEL}>{t("chat.send")}</span>
        </button>
        <button type="button" onClick={() => setListed(!listed && !sending)} aria-disabled={sending} aria-expanded={listed} aria-label={t("attach.markUp.edits")} title={t("attach.markUp.edits")}
          className={cn(SEND_PART, "w-[26px] justify-center rounded-e-full border-s-[0.5px] border-black/15 pe-0.5")}>
          <ChevronDown size={12} />
        </button>
      </div>
      {menu.shown && (
        <div role="group" aria-label={t("attach.markUp.edits")} data-viewer-scrolls="" {...menu.exitProps}
          className={cn("absolute end-0 top-[calc(100%+4px)] z-[2] max-h-[60vh] w-max min-w-[min(260px,calc(100vw-112px))] max-w-[min(400px,calc(100vw-112px))] origin-top-right gap-0! overflow-y-auto text-[14px] leading-5 text-ink rtl:origin-top-left", MENU_SHEET, menu.className)}>
          <EditList marks={marks} />
        </div>
      )}
    </div>
  );
}
