import type { ReactNode } from "react";
import type { GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";

const LETTER_PAINTS = [
  "bg-purple-500/15 text-[color-mix(in_srgb,var(--color-purple-500)_60%,var(--color-ink))]",
  "bg-cyan-500/15 text-[color-mix(in_srgb,var(--color-cyan-500)_60%,var(--color-ink))]",
  "bg-orange-500/15 text-[color-mix(in_srgb,var(--color-orange-500)_60%,var(--color-ink))]",
  "bg-emerald-500/15 text-[color-mix(in_srgb,var(--color-emerald-500)_60%,var(--color-ink))]",
] as const;

export function MemberLetter({ name, index }: { name: string; index: number }) {
  return (
    <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg text-label font-semibold", LETTER_PAINTS[index % LETTER_PAINTS.length])}>
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

export const PartTitle = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn("text-small font-medium text-ink-secondary", className)}>{children}</div>;

export function ImportNote({ icon: Icon, title, children }: { icon?: GlyphIcon; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="mt-4 px-4 py-3 text-label text-ink-secondary">
      <div className="flex items-center gap-1.5 font-medium text-ink">{Icon && <Icon size={13} />}{title}</div>
      {children}
    </div>
  );
}

export function ImportFact({ icon: Icon, children }: { icon: GlyphIcon; children: ReactNode }) {
  return <span className="flex items-center gap-1.5 rounded-full bg-raised px-3 py-1.5"><Icon size={13} />{children}</span>;
}
