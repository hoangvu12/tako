import { useState } from "react";
import { Globe, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";
import { siteIconUrl } from "@/lib/site-icon";

export function SiteIcon({ site, size, missing: Missing = Globe, missingSize = size, className }: { site?: string; size: number; missing?: GlyphIcon; missingSize?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const icon = site === undefined ? null : siteIconUrl(site);
  return icon && !failed
    ? <img src={icon} alt="" decoding="async" draggable={false} onError={() => setFailed(true)} style={{ width: size, height: size }} className={cn("shrink-0 bg-[#f2f2f2] shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_8%,transparent)]", className)} />
    : <Missing size={missingSize} aria-hidden="true" className="shrink-0 text-ink-tertiary" />;
}
