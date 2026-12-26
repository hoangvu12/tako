import { ExternalLink } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";

export const BOOK_ROW = 58;

export function BookButton({ label, url, className }: { label: string; url: string; className?: string }) {
  return (
    <button type="button" onClick={() => void openExternalLink(url)}
      className={cn("ui-button ui-button-primary ui-button-pill relative gap-1.5 font-medium touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-1.5", className)}>
      {label}<ExternalLink size={14} aria-hidden="true" />
    </button>
  );
}
