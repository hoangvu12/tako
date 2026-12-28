import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { AlertTriangle } from "@/icons";
import { FoldRow } from "./Fold";

export function HistoryRow({ when, title, quiet, failed, value, details, open, onToggle }: {
  when: ReactNode;
  title: string;
  quiet?: boolean;
  failed?: boolean;
  value?: string;
  details: readonly { name: string; text: ReactNode }[];
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <li className={cn("list-none rounded-(--row-radius,8px) bg-(--row-fill,transparent) text-(length:--row-title-size,13px)/(--row-title-line,18px) tracking-(--row-tracking,0.015em) tabular-nums [--row-gap:10px] [--row-min:40px] [--row-title-weight:var(--font-weight-normal)] touch:[--row-min:44px]",
      open && "bg-[image:linear-gradient(color-mix(in_srgb,var(--color-ink)_3.5%,transparent)_0_100%)]")}>
      <FoldRow title={title} tone={quiet ? "quiet" : undefined} open={open} onToggle={onToggle} className="bg-transparent"
        value={(failed || value) && <span className="flex items-center gap-2">{failed && <AlertTriangle size={14} aria-hidden="true" className="shrink-0 text-warning touch:size-4.5" />}{value}</span>}
        leading={<span className="min-w-[100px] shrink-0 whitespace-nowrap text-ink-tertiary @max-[420px]:hidden">{when}</span>}
        hint={<span className="hidden text-ink-tertiary @max-[420px]:block">{when}</span>}>
        <dl className="m-0 grid grid-cols-[minmax(66px,auto)_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 ps-[calc(var(--row-x,8px)+110px)] pe-(--row-x,8px) pb-3 @max-[420px]:ps-(--row-x,8px)">
          {details.map(({ name, text }) => (
            <div key={name} className="contents">
              <dt className="text-ink-tertiary">{name}</dt>
              <dd className="m-0 wrap-anywhere text-ink-secondary">{text}</dd>
            </div>
          ))}
        </dl>
      </FoldRow>
    </li>
  );
}
