// The place sheets' small pieces, drawn only with the skin's tokens so every skin gets its own version.
import type { HTMLAttributes, ReactNode } from "react";
import { Check, ChevronLeft, Cloud } from "../../icons";
import { cn } from "@/lib/cn";
import { cloudColorFill } from "@/lib/cloud-look";

const TAG = "inline-flex min-h-5 items-center gap-1 rounded-full bg-ink/[0.06] px-2 text-[12px] font-medium leading-4 text-ink-secondary";

export function Heading({ title, sub }: { title: string; sub?: ReactNode }) {
  return <div className="flex flex-col gap-1 pe-10">
    <h2 id="cloud-add-title" tabIndex={-1} className="text-[17px] font-medium leading-6 tracking-[-0.008em] text-ink outline-none! [text-wrap:balance]">{title}</h2>
    {sub && <p className="text-[14px] leading-5 text-ink-secondary [text-wrap:pretty]">{sub}</p>}
  </div>;
}

export function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick}
    className="-ms-1.5 inline-flex items-center gap-0.5 self-start rounded-full py-1 pe-2.5 ps-1 text-[13px] leading-[18px] text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink motion-reduce:transition-none">
    <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" className="rtl:-scale-x-100" />{label}
  </button>;
}

export function Tag({ children, className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span {...props} className={cn(TAG, className)}>{children}</span>;
}

/** A step of a short checklist: done (a tick), now (turning, still in reduced motion), or next (an empty ring). */
function StepMark({ state, size = 20 }: { state: "done" | "now" | "next"; size?: number }) {
  if (state === "done") return <span aria-hidden="true" style={{ width: size, height: size }}
    className="grid shrink-0 place-items-center rounded-full bg-ink text-app"><Check size={Math.round(size * 0.6)} strokeWidth={2.4} /></span>;
  return <span aria-hidden="true" style={{ width: size, height: size }}
    className={cn("block shrink-0 rounded-full border-[1.5px]", state === "now" ? "animate-spin border-transparent border-t-ink motion-reduce:animate-none" : "border-transparent")} />;
}

export function Checklist({ items, label }: { label?: string; items: Array<{ key: string; state: "done" | "now" | "next"; title: string; detail?: string | null }> }) {
  return <ol aria-label={label} className="flex flex-col gap-0.5">
    {items.map(item => <li key={item.key} aria-current={item.state === "now" ? "step" : undefined}
      className={cn("grid grid-cols-[20px_minmax(0,1fr)] items-start gap-3 rounded-[12px] px-3 py-2.5", item.state === "now" && "bg-ink/[0.04]")}>
      <StepMark state={item.state} />
      <span className="min-w-0">
        <span className={cn("block text-[14px] leading-5", item.state === "next" ? "text-ink-secondary" : "text-ink")}>{item.title}</span>
        {item.detail && <span className="block break-words text-[13px] leading-[18px] text-ink-secondary">{item.detail}</span>}
      </span>
    </li>)}
  </ol>;
}

/** A saved server's colour as the switcher draws it: a rounded tile with the Cloud mark. */
export function CloudTile({ color, size = 22 }: { color: unknown; size?: number }) {
  return <span aria-hidden="true" style={{ width: size, height: size, background: cloudColorFill(color) }}
    className="grid shrink-0 place-items-center rounded-[7px] text-white"><Cloud size={Math.round(size * 0.62)} strokeWidth={2.2} /></span>;
}
