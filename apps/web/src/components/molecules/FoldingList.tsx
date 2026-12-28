import { useEffect, useState, type ReactNode } from "react";
import { createTreeController, Tree, TreeItem, TreeItemLabel, type TreeItemData } from "@ui-sdk/react/tree";
import { cn } from "@/lib/cn";

export interface FoldingRowPlace { id: string; opens: boolean; within?: string }

const nested = (rows: readonly FoldingRowPlace[], within?: string): TreeItemData[] =>
  rows.filter((row) => row.within === within).map(({ id, opens }) => ({ value: id, label: id, ...(opens ? { children: nested(rows, id) } : {}) }));

const isKey = (event: Event | object | undefined): event is KeyboardEvent => event !== undefined && "key" in event;

export function FoldingList({ label, rows, chosen, open, landsOn, onPress, onFold, className, children }: {
  label: string;
  rows: readonly FoldingRowPlace[];
  chosen: string | null;
  open: readonly string[];
  landsOn: string | null;
  onPress: (id: string, pointedAt: EventTarget | null) => void;
  onFold: (id: string, opens: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  const [list] = useState(createTreeController);
  useEffect(() => { if (landsOn !== null) list.focus(landsOn); }, [list, landsOn]);
  return (
    <Tree
      aria-label={label}
      controller={list}
      items={nested(rows)}
      value={chosen}
      onValueChange={(next, { event }) => {
        const pressed = next ?? chosen;
        if (pressed !== null && isKey(event) && event.key === " ") onPress(pressed, null);
      }}
      onAction={(id, { event }) => { onPress(id, isKey(event) ? null : event?.target ?? null); }}
      expanded={[...open]}
      expandOnPress={false}
      onExpandedChange={(next) => {
        const opened = next.find((id) => !open.includes(id)), changed = opened ?? open.find((id) => !next.includes(id));
        if (changed !== undefined) onFold(changed, opened !== undefined);
      }}
      className={className}
    >
      {children}
    </Tree>
  );
}

export function FoldingRow({ id, busy, end, className, children, ...hooks }: { id: string; busy?: boolean; end?: ReactNode; className?: string; children: ReactNode; [hook: `data-${string}`]: string }) {
  return (
    <TreeItem
      {...hooks}
      value={id}
      aria-busy={busy || undefined}
      className={cn(
        "relative cursor-pointer select-none [--focus-tint:transparent] not-forced-colors:outline-none",
        "before:pointer-events-none before:absolute before:inset-y-0 before:-inset-x-2 before:rounded-[10px] before:content-[''] hover:before:bg-ink/[0.06] focus:before:bg-ink/[0.06]", className,
      )}
    >
      <TreeItemLabel className="contents">{children}</TreeItemLabel>
      {end}
    </TreeItem>
  );
}
