import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";
import { TakoPicture, type TakoPictureProps } from "@/components/molecules/TakoPicture";
import { TakoAvatar } from "@/components/atoms/Avatar";
import type { TakoColor } from "@/lib/mascot";
import { spring } from "./motion";

export function LoadingMascot({ size }: { size: number }) {
  return <span aria-hidden className="inline-flex shrink-0"><TakoAvatar color="green" size={size} state="loading" trackPointer={false} label="" /></span>;
}

export function EmptyState({ tako, mascot, title, body, action, secondary, tone = "empty", className }: {
  tako?: TakoPictureProps;
  mascot?: TakoColor;
  title: string;
  body?: ReactNode;
  action?: { label: string; onClick: () => void; icon?: ReactNode };
  secondary?: { label: string; onClick: () => void };
  tone?: "empty" | "error";
  className?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      role={tone === "error" ? "alert" : undefined}
      data-empty-state={tone}
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...spring.settle, opacity: { duration: 0.2 } }}
      className={cn("mx-auto flex w-full max-w-[300px] flex-col items-center px-6 py-10 text-center", className)}
    >
      {tako ? <TakoPicture size={96} {...tako} /> : mascot ? <TakoAvatar color={mascot} size={64} state="idle" label="" /> : null}
      <h2 className="mt-5 text-[18px] font-semibold leading-6 text-ink">{title}</h2>
      {body && <p className="mt-1.5 text-[15px] leading-[22px] text-ink-secondary">{body}</p>}
      {action && (
        <button type="button" onClick={action.onClick} className="mobile-press mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-6 text-[15px] font-semibold text-app">
          {action.icon}{action.label}
        </button>
      )}
      {secondary && (
        <button type="button" onClick={secondary.onClick} className="mobile-press mt-2 inline-flex min-h-11 items-center justify-center rounded-full px-5 text-[15px] font-semibold text-ink-secondary">
          {secondary.label}
        </button>
      )}
    </motion.div>
  );
}
