import { cn } from "@/lib/cn";
import { siteOf } from "../../../../../../../packages/shared/cards/card";
import { SiteIcon } from "@/components/organisms/found-cards/SiteIcon";

export function SiteLine({ name, url, className }: { name: string; url: string; className?: string }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5 text-label text-ink-tertiary", className)}>
      <SiteIcon site={siteOf(url)} size={16} className="rounded-[4px]" />
      <span dir="auto" className="truncate">{name}</span>
    </span>
  );
}
