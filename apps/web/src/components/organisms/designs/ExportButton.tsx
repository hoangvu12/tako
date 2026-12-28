import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { forgetExportResult, useDesignExport, type ShownExport } from "@/state/server-data/design-exports";
import { Icon } from "@/components/atoms/icons/Icon";
import { roundButtonCls } from "@/components/molecules/ListRows";
import { useMenuMotion } from "@/components/molecules/MenuMotion";
import { ALL_SCREENS, ExportMenu, exportingWords, type ExportChoice } from "./ExportMenu";
import type { PlayedDesign } from "./use-played-design";

const FADES = "transition-opacity duration-150 ease-out motion-reduce:transition-none";

export function ExportButton({ botId, designId, played: { play, problem } }: { botId: string; designId: string; played: PlayedDesign }) {
  const design = play?.design;
  const isHidden = problem === "gone" || (design ? !design.screens.length : problem !== null);
  const [wantsOpen, setOpen] = useState(false);
  const open = wantsOpen && !isHidden;
  const motion = useMenuMotion(open);
  const [choice, setChoice] = useState<ExportChoice>({ screen: ALL_SCREENS, format: "png", scale: 1 });
  const shown = useDesignExport(designId);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    forgetExportResult(designId);
    if (restoreFocus) button.current?.focus();
  }, [designId]);
  const choose = (next: ExportChoice) => {
    setChoice(next);
    forgetExportResult(designId);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    close(true);
  };
  const label = shown?.state === "working" ? exportingWords(shown) : t("design.export.open");

  return (
    <div inert={isHidden || !design} onKeyDown={onKeyDown} className={cn("pointer-events-auto relative ms-auto shrink-0", FADES, isHidden && "opacity-0")}>
      <button
        ref={button}
        type="button"
        data-canvas-export
        onClick={() => (open ? close(true) : setOpen(true))}
        aria-label={label}
        title={open ? undefined : label}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(roundButtonCls, "relative")}
      >
        <Icon name="arrow-bracket-to-down" size={16} />
        <Ring shown={shown} isNeeded={!open} />
      </button>
      {motion.shown && design && <ExportMenu botId={botId} design={design} choice={choice} onChoice={choose} shown={shown} open={open} motion={motion} button={button} onClose={close} />}
    </div>
  );
}

function Ring({ shown, isNeeded }: { shown: ShownExport | null; isNeeded: boolean }) {
  const isWorking = shown?.state === "working", hasFailed = shown?.state === "failed";
  const done = isWorking ? shown.done / Math.max(1, shown.of) : shown ? 1 : 0;
  return (
    <svg
      viewBox="0 0 36 36"
      aria-hidden="true"
      data-leaving={isNeeded && (isWorking || hasFailed) ? undefined : ""}
      data-phase={hasFailed ? "failed" : undefined}
      data-indeterminate={isWorking && shown.of < 2 ? "" : undefined}
      className="upload-ring pointer-events-none absolute -inset-[0.5px] -rotate-90"
    >
      <circle cx="18" cy="18" r="17.25" pathLength={100} className="upload-ring-stroke" style={isWorking && shown.of < 2 ? undefined : { strokeDashoffset: 100 - done * 100 }} />
    </svg>
  );
}
