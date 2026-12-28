import { cn } from "@/lib/cn";

export function Kbd({ keys, className }: { keys: string; className?: string }) {
  return <kbd className={cn("inline-flex h-5 shrink-0 items-center rounded-square bg-fill px-1.5 font-sans text-note text-ink-secondary forced-colors:border", className)}>{keys}</kbd>;
}
