import { useState } from "react";
import { Globe, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";
import { siteIconUrl } from "@/lib/site-icon";

export function SiteIcon({ site, size, missing: Missing = Globe, missingSize = size, className }: { site?: string; size: number; missing?: GlyphIcon; missingSize?: number; className?: string }) {
  const [failed, setFailed] = useState<string>();
  const [loaded, setLoaded] = useState<string>();
  const icon = site === undefined ? null : siteIconUrl(site);
  return icon && failed !== icon
    ? <img src={icon} alt="" decoding="async" draggable={false} onLoad={() => setLoaded(icon)} onError={() => setFailed(icon)} style={{ width: size, height: size }} className={cn("shrink-0", loaded === icon ? "bg-[#f2f2f2] shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_8%,transparent)]" : "opacity-0", className)} />
    : <Missing size={missingSize} aria-hidden="true" className="shrink-0 text-ink-tertiary" />;
}
