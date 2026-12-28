import type { ComponentProps, ReactNode } from "react";
import { TabsList, TabsTab } from "@ui-sdk/react/tabs";
import { cn } from "@/lib/cn";

export function IconTabList({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <TabsList aria-label={label} className={cn("flex min-w-0 items-center gap-0.5 drawer:gap-1", className)}>{children}</TabsList>;
}

export function IconTab({ label, className, ...tab }: Omit<ComponentProps<typeof TabsTab>, "aria-label" | "title" | "className"> & { label: string; className?: string }) {
  return (
    <TabsTab
      {...tab}
      aria-label={label}
      title={label}
      className={cn("relative flex h-7 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink-secondary not-forced-colors:outline-none hover:bg-fill aria-selected:bg-fill-hover aria-selected:text-ink touch:h-9 touch:w-10 [&>:first-child]:opacity-60 aria-selected:[&>:first-child]:opacity-100 drawer:h-11 drawer:w-13 drawer:min-w-10 drawer:shrink drawer:rounded-[12px]", className)}
    />
  );
}
