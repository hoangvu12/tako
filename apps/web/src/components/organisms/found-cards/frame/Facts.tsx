import type { ReactNode } from "react";

export function Facts({ children }: { children: ReactNode }) {
  return <dl className="px-4 pb-1.5 [&>div+div]:border-t [&>div+div]:border-ink/[0.04]">{children}</dl>;
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-5 py-3.5 text-[14px] leading-5">
      <dt className="w-[72px] shrink-0 text-ink-tertiary">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}
