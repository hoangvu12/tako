import { createContext, use, useRef, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { Tabs as TabsPart, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { cn } from "@/lib/cn";
import { useSystemSegments } from "@/lib/system-segments";
import { FRONT_EDGE_LEADS, slidingFill } from "./sliding-fill";

interface Chosen {
  value: string | null;
  choose: (value: string) => void;
}

const ChosenTab = createContext<Chosen | null>(null);

export function Tabs<V extends string>({ value, onValueChange, children, className, ...hooks }: {
  value: V | null;
  onValueChange: (value: V) => void;
  children: ReactNode;
  className?: string;
  [hook: `data-${string}`]: string | undefined;
}) {
  const choose = (next: string | null) => {
    if (next !== null && next !== value) onValueChange(next as V);
  };
  return (
    <TabsPart {...hooks} value={value} onValueChange={choose} className={className}>
      <ChosenTab value={{ value, choose }}>{children}</ChosenTab>
    </TabsPart>
  );
}

export function TabList({ tabs, label, className }: {
  tabs: readonly { value: string; label: ReactNode; count?: ReactNode; disabled?: boolean }[];
  label: string;
  className?: string;
}) {
  const room = useRef<HTMLDivElement>(null);
  const chosen = use(ChosenTab);
  if (!chosen) throw new Error("TabList belongs inside Tabs");
  const at = Math.max(0, tabs.findIndex((tab) => tab.value === chosen.value));
  const phoneCanDraw = tabs.every((tab) => typeof tab.label === "string" && tab.count === undefined && !tab.disabled);
  const drawnByPhone = useSystemSegments(room, { options: tabs, value: chosen.value, plain: phoneCanDraw, selected: at, label }, chosen.choose);

  if (drawnByPhone) {
    return <div ref={room} aria-hidden="true" data-segmented-room="" className={cn("h-9 max-w-full", className)} style={{ width: tabs.length * 120 }} />;
  }
  return (
    <TabsList
      ref={room}
      aria-label={label}
      data-segmented=""
      style={{ "--seg-count": tabs.length, "--seg-index": at } as CSSProperties}
      className={cn("relative isolate flex min-w-0 gap-0.5", className)}
    >
      <TabsIndicator
        data-tab-fill=""
        data-segmented-pill=""
        style={slidingFill("active-tab")}
        className={cn("-z-10 rounded-full bg-fill forced-colors:border", FRONT_EDGE_LEADS)}
      />
      {tabs.map((tab) => (
        <TabsTab
          key={tab.value}
          value={tab.value}
          disabled={tab.disabled}
          data-tab={tab.value}
          className="tako-press relative h-[26px] min-w-0 rounded-full px-2 text-label text-ink-secondary not-forced-colors:outline-none ready:hover:text-ink keyboard:text-ink aria-selected:text-ink off:text-ink-off touch:h-9 touch:px-3 max-sm:text-lead touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-1 touch:before:content-['']"
        >
          <span className="block truncate">{tab.label}{tab.count !== undefined && <span className="ms-1.5 tabular-nums text-ink-secondary">{tab.count}</span>}</span>
        </TabsTab>
      ))}
    </TabsList>
  );
}

export function BareTabList({ label, className, ...list }: Omit<ComponentProps<"div">, "role" | "aria-label"> & { label: string }) {
  return <TabsList {...list} aria-label={label} className={className} />;
}

export function BareTab({ className, ...tab }: Omit<ComponentProps<"button">, "role" | "type" | "value" | "tabIndex"> & { value: string }) {
  return <TabsTab {...tab} className={cn("cursor-pointer not-forced-colors:outline-none off:cursor-default", className)} />;
}

export function TabPanel({ value, label, tabIndex, children, className }: { value: string; label?: string; tabIndex?: -1; children: ReactNode; className?: string }) {
  return <TabsPanel value={value} aria-label={label} tabIndex={tabIndex} className={cn("not-forced-colors:outline-none", className)}>{children}</TabsPanel>;
}
