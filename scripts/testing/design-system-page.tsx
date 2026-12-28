import type { ReactNode } from "react";
import { cn } from "../../apps/web/src/lib/cn";

export type Forced = "hover" | "active" | "focus";
export interface Column { caption: string; forced?: Forced; off?: boolean; busy?: boolean; chosen?: boolean }

export const FINGER = matchMedia("(hover: none), (pointer: coarse)").matches;

export function Group({ title, columns, children }: { title: string; columns?: Column[]; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-1 items-baseline md:grid-cols-[120px_1fr]">
        <h2 className="whitespace-nowrap text-lead font-medium">{title}</h2>
        {columns && (
          <div className="hidden grid-cols-6 md:grid">
            {columns.map((column) => <span key={column.caption} className="text-small text-ink-tertiary">{column.caption}</span>)}
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

export function FieldCell({ caption, children }: { caption: string; children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-1.5"><span className="text-small text-ink-tertiary">{caption}</span>{children}</div>;
}

export function Line({ name, children, className, nameAtTop }: { name: string; children: ReactNode; className?: string; nameAtTop?: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-x-0 gap-y-2 md:grid-cols-[120px_1fr] md:items-center">
      <span className={cn("text-label text-ink-secondary", nameAtTop && "md:self-start md:leading-[26px]")}>{name}</span>
      <div data-line={name} className={cn("flex min-w-0 flex-wrap items-center gap-3", className)}>{children}</div>
    </div>
  );
}
