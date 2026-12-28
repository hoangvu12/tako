import type { ReactNode } from "react";
import type { GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";
import { Card } from "@/components/molecules/RowGroup";
import { rowCls, rowHintCls, RowIcon, rowTitleCls } from "@/components/molecules/Row";

export function SetupFrame({ rows, className, children, ...rest }: {
  rows: boolean;
  className?: string;
  children: ReactNode;
  [data: `data-${string}`]: string | undefined;
}) {
  const box = (
    <div {...rest} className={cn("min-w-0", rows ? cn(rowCls, "flex-col items-stretch gap-0") : "rounded-xl border border-transparent bg-control/30 p-3", className)}>
      {children}
    </div>
  );
  return rows ? <Card>{box}</Card> : box;
}

export function SetupHead({ rows, icon: Icon, title, description }: { rows: boolean; icon: GlyphIcon; title?: string; description?: string | null }) {
  return (
    <div className={cn("flex", rows ? "items-center gap-[var(--row-gap,8px)]" : "items-start gap-2.5")}>
      {rows ? <RowIcon icon={Icon} /> : (
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-inset text-ink-secondary">
          <Icon size={14} />
        </span>
      )}
      <div className="min-w-0">
        {title && <div data-row-title="" className={rows ? rowTitleCls : "text-label font-semibold text-ink"}>{title}</div>}
        {description && <p data-row-hint="" className={rows ? cn(rowHintCls, "m-0") : "m-0 mt-0.5 text-[12px] leading-relaxed text-ink-secondary"}>{description}</p>}
      </div>
    </div>
  );
}
