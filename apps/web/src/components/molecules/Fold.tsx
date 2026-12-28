import { useId, useState, type ReactNode } from "react";
import { Collapsible, CollapsiblePanel } from "@ui-sdk/react/collapsible";
import { cn } from "@/lib/cn";
import { ChevronDown, ChevronRight } from "@/icons";
import { Pressable } from "@/components/atoms/Pressable";
import { TextButton } from "@/components/atoms/TextButton";
import { rowArrowCls, rowCls, RowText, RowValue } from "./Row";

const MOTION = "h-(--collapsible-panel-height) transition-[height,opacity] duration-base ease-[cubic-bezier(0.165,0.84,0.44,1)] motion-reduce:transition-none data-starting-style:h-0 data-starting-style:overflow-hidden data-starting-style:opacity-0 data-ending-style:h-0 data-ending-style:overflow-hidden data-ending-style:opacity-0";

export function Fold({ open, animate = true, keepMounted, id, className, children }: { open: boolean; animate?: boolean; keepMounted?: boolean; id?: string; className?: string; children: ReactNode }) {
  return (
    <Collapsible open={open} className="contents">
      <CollapsiblePanel id={id} keepMounted={keepMounted} className={cn("min-w-0", animate && MOTION, className)}>{children}</CollapsiblePanel>
    </Collapsible>
  );
}

export function FoldRow({ title, tone, hint, value, leading, open: held, onToggle, keepMounted, className, holds, children, ...rest }: {
  title: string;
  tone?: "quiet";
  hint?: ReactNode;
  value?: ReactNode;
  leading?: ReactNode;
  open?: boolean;
  onToggle?: () => void;
  keepMounted?: boolean;
  className?: string;
  holds?: string;
  children: ReactNode;
  "data-routine-row"?: string;
}) {
  const [own, setOwn] = useState(false);
  const id = useId();
  const open = held ?? own;
  return (
    <>
      <Pressable {...rest} look="row" aria-expanded={open} aria-controls={open || keepMounted ? id : undefined} onClick={onToggle ?? (() => setOwn(!own))} className={cn(rowCls, className)}>
        {leading}
        <RowText title={title} tone={tone} hint={hint} />
        <RowValue value={value} />
        <ChevronRight size={14} aria-hidden="true" className={cn(rowArrowCls, "transition-[rotate] duration-240 ease-(--tako-ease-out) motion-reduce:transition-none rtl:-scale-x-100", open && "rotate-90")} />
      </Pressable>
      <Fold open={open} id={id} keepMounted={keepMounted}><div className={cn("flex flex-col gap-(--group-gap,0px)", holds)}>{children}</div></Fold>
    </>
  );
}

export function FoldedWords({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <TextButton size="small" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)} className="-ms-1.5">
        <span className="flex items-center gap-1">{label}<ChevronDown size={12} aria-hidden="true" className={cn("transition-[rotate] duration-240 ease-(--tako-ease-out) motion-reduce:transition-none", open && "rotate-180")} /></span>
      </TextButton>
      <Fold open={open} id={id}>{children}</Fold>
    </>
  );
}

export function FoldSection(props: Pick<Parameters<typeof FoldRow>[0], "title" | "hint" | "open" | "onToggle" | "children">) {
  return <section data-settings-fold="" className="flex flex-col"><FoldRow {...props} keepMounted className="min-h-0 touch:min-h-11 rounded-xl bg-transparent px-3.5 py-2 max-sm:px-4" holds="gap-6 pt-1.5" /></section>;
}
