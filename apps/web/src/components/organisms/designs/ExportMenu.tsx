import type { RefObject } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { exportDesign, type ShownExport } from "@/state/server-data/design-exports";
import { inWrittenOrder } from "../../../../../../packages/shared/design/canvas-order";
import type { Design } from "../../../../../../packages/shared/design/design";
import { DESIGN_EXPORT_FORMATS, DESIGN_EXPORT_SCALES, isPictureFormat, type DesignExportFormat, type DesignExportScale } from "../../../../../../packages/shared/design/export";
import { Button } from "@/components/atoms/Button";
import { rowCls, RowText } from "@/components/molecules/Row";
import { SelectRow } from "@/components/molecules/ControlRows";
import { Popover } from "@/components/molecules/Popover";
import { Reveal } from "@/components/molecules/ConnectMotion";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { Problem } from "@/components/molecules/Problem";

export const ALL_SCREENS = "";
export interface ExportChoice { screen: string; format: DesignExportFormat; scale: DesignExportScale }

const FORMAT_NAMES: Record<DesignExportFormat, string> = { png: "PNG", jpeg: "JPEG", webp: "WebP", svg: "SVG", pdf: "PDF", html: "HTML" };
const FORMATS = DESIGN_EXPORT_FORMATS.map((value) => ({ value, label: FORMAT_NAMES[value] }));
const SCALES = DESIGN_EXPORT_SCALES.map((scale) => ({ value: String(scale), label: `${scale}×` }));
export const FADES = "transition-opacity duration-150 ease-out motion-reduce:transition-none";

export const exportingWords = ({ done, of }: { done: number; of: number }) => (of > 1 ? t("design.export.progress", { done, of }) : t("design.export.working"));

export function ExportMenu({ botId, design, choice, onChoice, shown, open, button, onClose }: {
  botId: string;
  design: Design;
  choice: ExportChoice;
  onChoice: (choice: ExportChoice) => void;
  shown: ShownExport | null;
  open: boolean;
  button: RefObject<HTMLElement | null>;
  onClose: (restoreFocus: boolean) => void;
}) {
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
    <Popover open={open} onClose={onClose} anchor={button} label={t("design.export.open")} initialFocus="content" data-canvas-export-menu="" className="w-[308px] max-w-[calc(100vw-24px)] gap-0.5 p-1.5">
      <div inert={isWorking} className={cn("flex flex-col gap-0.5", FADES, isWorking && "opacity-50")}>
        <SelectRow title={t("design.export.screens")} value={screen} options={options} onChange={(next) => onChoice({ ...choice, screen: next })} />
        <SelectRow title={t("design.export.format")} value={choice.format} options={FORMATS} onChange={(format) => onChoice({ ...choice, format })} />
        <div inert={!hasSize} className={cn(rowCls, FADES, !hasSize && "opacity-40")}>
          <RowText title={t("design.export.size")} />
          <SegmentedControl label={t("design.export.size")} value={String(choice.scale)} options={SCALES} onValueChange={(scale) => onChoice({ ...choice, scale: Number(scale) as DesignExportScale })} />
        </div>
      </div>
      <Reveal>{shown?.state === "saved" && shown.picturesNote && <p className="m-0 break-words px-2 pt-1.5 text-label text-ink-secondary">{shown.picturesNote}</p>}</Reveal>
      <Reveal>{hasFailed && <Problem at="inline" className="break-words px-2 pt-1.5">{shown.error}</Problem>}</Reveal>
      <div className="mt-1.5 flex items-center gap-2 px-2 pb-1">
        <span role="status" className="min-w-0 flex-1 truncate text-label tabular-nums text-ink-secondary">
          <span key={shown?.state} className="animate-fade-in">{isWorking ? exportingWords(shown) : shown?.state === "saved" ? t("design.export.saved") : ""}</span>
        </span>
        <Button
          size="row"
          look={isWorking ? "secondary" : "primary"}
          data-canvas-export-action
          onClick={(event) => { if (!isWorking) start(); else if (event.detail < 2) shown.cancel(); }}
          className="min-w-20"
        >
          {isWorking ? t("common.cancel") : hasFailed ? t("common.tryAgain") : t("design.export.start")}
        </Button>
      </div>
    </Popover>
  );
}
