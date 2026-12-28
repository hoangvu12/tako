import { createContext, useContext, useId, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { TextButton } from "@/components/atoms/TextButton";
import { HintOrError, rowHintCls } from "./Row";
import { useSpot } from "./settings-spot";

const sectionGapCls = (labelled: boolean) => (labelled ? "mt-[22px]" : "mt-3");

export const groupHeadCls = "text-(length:--group-head-size,13px)/(--group-head-line,18px) [font-weight:var(--group-head-weight,var(--font-weight-normal))] tracking-normal text-(--group-head-color,var(--color-ink-secondary))";

export function CardLabel({ children, action, hint, id }: { children?: ReactNode; action?: ReactNode; hint?: ReactNode; id?: string }) {
  const spot = useSpot(children);
  return (
    <div data-settings-group-head="" className="mb-(--group-head-gap,10px) flex min-h-(--group-head-line,18px) items-center gap-3 px-(--group-words-x,12px)">
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-x-3 gap-y-1 max-sm:flex-wrap">
          {children && <h3 id={id} {...spot} data-settings-heading="" className={cn(groupHeadCls, "m-0 min-w-0")}>{children}</h3>}
          {action}
        </div>
        {hint && <p data-settings-group-hint="" className={cn(rowHintCls, "m-0 mt-0.5")}>{hint}</p>}
      </div>
    </div>
  );
}

export function LabelAction({ children, onClick, ...rest }: { children: ReactNode; onClick: () => void; disabled?: boolean; "aria-label"?: string; "data-panel-action"?: string; "data-panel-page"?: string; "data-phone-link-another"?: string; "data-not-refreshed"?: "" }) {
  return <TextButton {...rest} onClick={onClick} className="-my-1 -me-1.5 max-w-none touch:before:-top-5 touch:before:-bottom-1">{children}</TextButton>;
}

const InSections = createContext(false);

export function PanelSections({ children, className, ...rest }: { children: ReactNode; className?: string; "data-panel-tabpanel"?: string }) {
  return (
    <InSections.Provider value={true}>
      <div {...rest} data-panel-sections="" className={cn("flex flex-col gap-[22px]", className)}>{children}</div>
    </InSections.Provider>
  );
}

export function SettingsLook({ children }: { children: ReactNode }) {
  return <div className="settings-look"><PanelSections className="settings-pane">{children}</PanelSections></div>;
}

interface SectionProps {
  label?: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  anchor?: string;
  footnote?: ReactNode;
  error?: ReactNode;
  withAbove?: boolean;
  className?: string;
  children: ReactNode;
  "data-settings-block"?: string;
  "data-sheet-group"?: string;
}

export const groupNoteCls = "m-0 px-(--group-words-x,12px) text-(length:--group-note-size,12px)/(--group-note-line,16px) tracking-(--row-tracking,0.015em) text-(--group-note-color,var(--color-ink-tertiary))";

export function RowSection({ label, hint, action, anchor, footnote, error, withAbove = false, className, children, ...rest }: SectionProps) {
  const inSections = useContext(InSections);
  const labelId = useId();
  return (
    <section
      {...rest}
      data-panel-card={anchor}
      aria-labelledby={typeof label === "string" ? labelId : undefined}
      className={cn("scroll-mt-4 has-[>[data-rows]:empty]:not-has-[[data-not-refreshed]]:hidden", !inSections && cn(sectionGapCls(Boolean(label)), "first:mt-0"), withAbove && "-mt-3", className)}
    >
      {(label || action) && <CardLabel id={labelId} action={action} hint={hint}>{label}</CardLabel>}
      {children}
      {(error || footnote) && <p data-settings-footnote="" className={cn(groupNoteCls, "mt-(--group-note-gap,8px) empty:hidden")}>{error ? <HintOrError hint={footnote} error={error} /> : footnote}</p>}
    </section>
  );
}

export const rowsCls = "flex flex-col gap-(--group-gap,0px) [overflow:var(--group-overflow,hidden)] rounded-(--group-radius,12px) border-(length:--group-border,0.5px) border-edge bg-(--group-fill,var(--color-composer)) p-(--group-pad,4px)";

export function Rows({ look, className, children, ...rest }: { look?: "page"; className?: string; children: ReactNode; "data-routine-card"?: string }) {
  return <div {...rest} data-rows={look ?? ""} className={cn(rowsCls, "empty:hidden", className)}>{children}</div>;
}

export function Card({ children, ...section }: SectionProps) {
  return <RowSection {...section}><Rows>{children}</Rows></RowSection>;
}
