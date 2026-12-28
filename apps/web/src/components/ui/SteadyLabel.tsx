import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export function SteadyLabel({ words, align = "center", children }: { words: readonly string[]; align?: "center" | "start"; children: ReactNode }) {
  return (
    <span className={cn("grid min-w-0", align === "start" ? "justify-items-start" : "justify-items-center")}>
      {words.map((word) => <span key={word} aria-hidden="true" data-word={word} className="invisible col-start-1 row-start-1 h-0 before:content-[attr(data-word)]" />)}
      <span className="col-start-1 row-start-1 inline-flex min-w-0 items-center gap-1">{children}</span>
    </span>
  );
}
