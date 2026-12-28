import { useEffect, useRef, type RefObject } from "react";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { exportDesign, type ShownExport } from "@/state/server-data/design-exports";
import { inWrittenOrder } from "../../../../../../packages/shared/design/canvas-order";
import type { Design } from "../../../../../../packages/shared/design/design";
import { DESIGN_EXPORT_FORMATS, DESIGN_EXPORT_SCALES, isPictureFormat, type DesignExportFormat, type DesignExportScale } from "../../../../../../packages/shared/design/export";
import { pillCls, pillPrimaryCls, rowCls, RowText, SelectRow } from "@/components/molecules/ListRows";
import { MENU_SHEET } from "@/components/molecules/menu-recipe";
import type { MenuMotion } from "@/components/molecules/MenuMotion";
import { Reveal } from "@/components/molecules/ConnectMotion";
import { Segmented } from "@/components/atoms/Segmented";

export const ALL_SCREENS = "";
export interface ExportChoice { screen: string; format: DesignExportFormat; scale: DesignExportScale }

const FORMAT_NAMES: Record<DesignExportFormat, string> = { png: "PNG", jpeg: "JPEG", webp: "WebP", svg: "SVG", pdf: "PDF", html: "HTML" };
const FORMATS = DESIGN_EXPORT_FORMATS.map((value) => ({ value, label: FORMAT_NAMES[value] }));
const SCALES = DESIGN_EXPORT_SCALES.map((scale) => ({ value: String(scale), label: `${scale}×` }));
export const FADES = "transition-opacity duration-150 ease-out motion-reduce:transition-none";

export const exportingWords = ({ done, of }: { done: number; of: number }) => (of > 1 ? t("design.export.progress", { done, of }) : t("design.export.working"));

export function ExportMenu({ botId, design, choice, onChoice, shown, open, motion, button, onClose }: {
  botId: string;
  design: Design;
  choice: ExportChoice;
  onChoice: (choice: ExportChoice) => void;
  shown: ShownExport | null;
  open: boolean;
  motion: MenuMotion;
  button: RefObject<HTMLElement | null>;
  onClose: (restoreFocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const inside = useRef({
    contains: (target: unknown) => target instanceof Element
      && (Boolean(menu.current?.contains(target) || button.current?.contains(target)) || target.closest("[data-panel-listbox]") !== null),
  });
  usePopoverDismiss(open, inside, () => onClose(false));
  useEffect(() => { if (open) menu.current?.focus({ preventScroll: true }); }, [open]);

  const { screens, nodes } = design;
  const names = inWrittenOrder(design).map((id) => ({ value: id, label: nodes[id]?.name ?? t("design.pick.screen") }));
  const options = screens.length > 1 ? [{ value: ALL_SCREENS, label: t("design.export.all", { count: screens.length }) }, ...names] : names;
  const screen = options.some(({ value }) => value === choice.screen) ? choice.screen : options[0]!.value;
  const isWorking = shown?.state === "working", hasFailed = shown?.state === "failed";
  const hasSize = isPictureFormat(choice.format);
  const start = () => void exportDesign(botId, design.id, {
    format: choice.format,
    ...(hasSize ? { scale: choice.scale } : {}),
    ...(screen === ALL_SCREENS ? {} : { screen }),
  });

  return (
    <div
      ref={menu}
      role="dialog"
      data-canvas-export-menu
      aria-label={t("design.export.open")}
      tabIndex={-1}
      onMouseDown={(event) => event.stopPropagation()}
      className={cn("absolute end-0 top-full mt-1.5 w-[308px] max-w-[calc(100vw-24px)] origin-top-right outline-none rtl:origin-top-left", MENU_SHEET, motion.className)}
      {...motion.exitProps}
    >
      <div inert={isWorking} className={cn("flex flex-col gap-0.5", FADES, isWorking && "opacity-50")}>
        <SelectRow title={t("design.export.screens")} value={screen} options={options} onChange={(next) => onChoice({ ...choice, screen: next })} />
        <SelectRow title={t("design.export.format")} value={choice.format} options={FORMATS} onChange={(format) => onChoice({ ...choice, format })} />
        <div inert={!hasSize} className={cn(rowCls, FADES, !hasSize && "opacity-40")}>
          <RowText title={t("design.export.size")} />
          <Segmented aria-label={t("design.export.size")} value={String(choice.scale)} options={SCALES} onChange={(scale) => onChoice({ ...choice, scale: Number(scale) as DesignExportScale })} />
        </div>
      </div>
      <Reveal>{shown?.state === "saved" && shown.picturesNote && <p className="m-0 break-words px-2 pt-1.5 text-[13px] leading-[18px] text-ink-secondary">{shown.picturesNote}</p>}</Reveal>
      <Reveal>{hasFailed && <p role="alert" className="m-0 break-words px-2 pt-1.5 text-[13px] leading-[18px] text-danger">{shown.error}</p>}</Reveal>
      <div className="mt-1.5 flex items-center gap-2 px-2 pb-1">
        <span role="status" className="min-w-0 flex-1 truncate text-[13px] leading-[18px] tabular-nums text-ink-secondary">
          <span key={shown?.state} className="animate-fade-in">{isWorking ? exportingWords(shown) : shown?.state === "saved" ? t("design.export.saved") : ""}</span>
        </span>
        <button
          type="button"
          data-canvas-export-action
          onClick={(event) => { if (!isWorking) start(); else if (event.detail < 2) shown.cancel(); }}
          className={cn(isWorking ? pillCls : pillPrimaryCls, "min-w-[72px] justify-center")}
        >
          {isWorking ? t("common.cancel") : hasFailed ? t("common.tryAgain") : t("design.export.start")}
        </button>
      </div>
    </div>
  );
}
