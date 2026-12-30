import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export function NeedRow({ title, hint, isInChat = false, children, ...hooks }: { title: string; hint: ReactNode; isInChat?: boolean; children: ReactNode; [data: `data-${string}`]: string }) {
  return (
    <div {...hooks} className="flex items-center gap-3 rounded-field bg-fill py-2.5 pe-2.5 ps-3.5 drawer:py-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("font-medium text-ink", isInChat ? "text-body" : "text-label drawer:text-lead")}>{title}</span>
        <span className={cn("text-pretty text-ink-secondary", isInChat ? "text-label" : "text-small drawer:text-body")}>{hint}</span>
      </span>
      {children}
    </div>
  );
}
