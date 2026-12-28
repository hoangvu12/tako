import { LoaderCircle } from "@/icons";
import { cn } from "@/lib/cn";

const SIZES = { note: 12, text: 14, icon: 16, page: 24 } as const;

export function Spinner({ size = "text", label, className }: {
  size?: keyof typeof SIZES;
  label?: string;
  className?: string;
}) {
  return (
    <span role={label ? "status" : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={cn("inline-flex shrink-0", className)}>
      <LoaderCircle aria-hidden="true" size={SIZES[size]} className="animate-spin" />
    </span>
  );
}
