import type { ReactNode } from "react";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";

export const HOVER = "transition-colors duration-fast ease-out hover:bg-card-fill focus-visible:bg-card-fill";

export function Opener({ url, className, children }: { url: string; className: string; children: ReactNode }) {
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" onClick={(event) => { event.preventDefault(); void openExternalLink(url); }} className={cn("cursor-pointer text-start outline-none", HOVER, className)}>
      {children}
    </a>
  );
}
