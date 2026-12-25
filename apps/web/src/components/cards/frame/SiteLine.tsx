import { useState } from "react";
import { Globe } from "@/icons";
import { cn } from "@/lib/cn";
import { siteIconUrl } from "@/lib/site-icon";

export const siteOf = (url: string): string => new URL(url).hostname.replace(/^www\./, "");

/** A site's icon and a name, on one line: the store under a product, the seller under an event. */
export function SiteLine({ name, url, className }: { name: string; url: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const icon = siteIconUrl(siteOf(url));
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] text-ink-tertiary", className)}>
      {icon && !failed
        ? <img src={icon} alt="" decoding="async" draggable={false} onError={() => setFailed(true)} className="size-4 shrink-0 rounded-[4px] bg-[#f2f2f2] shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_8%,transparent)]" />
        : <Globe size={16} aria-hidden="true" className="shrink-0" />}
      <span dir="auto" className="truncate">{name}</span>
    </span>
  );
}
