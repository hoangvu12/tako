import type { ReactNode } from "react";

export function Heading({ id, children, end }: { id?: string; children: ReactNode; end?: ReactNode }) {
  return (
    <div className="mb-2 mt-6 flex justify-between gap-3 px-3.5 text-small text-ink-tertiary in-[.tako-mobile]:px-4 in-[.tako-mobile]:text-body">
      <h3 id={id} className="m-0 text-[length:inherit] font-normal leading-[inherit]">{children}</h3>
      <span className="tabular-nums">{end}</span>
    </div>
  );
}
