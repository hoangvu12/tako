import type { ReactNode } from "react";
import { Collapsible, CollapsiblePanel } from "@ui-sdk/react/collapsible";
import { cn } from "@/lib/cn";

const MOTION = "h-(--collapsible-panel-height) transition-[height,opacity] duration-base ease-[cubic-bezier(0.165,0.84,0.44,1)] motion-reduce:transition-none data-starting-style:h-0 data-starting-style:opacity-0 data-ending-style:h-0 data-ending-style:overflow-hidden data-ending-style:opacity-0";

export function Fold({ open, animate, children }: { open: boolean; animate: boolean; children: ReactNode }) {
  return (
    <Collapsible open={open} className="contents">
      <CollapsiblePanel className={cn("min-w-0", animate && MOTION)}>{children}</CollapsiblePanel>
    </Collapsible>
  );
}
