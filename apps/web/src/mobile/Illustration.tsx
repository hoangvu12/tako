import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";
import { TakoPicture, type TakoPictureProps } from "@/components/ui/TakoPicture";
import { MausAvatar } from "@/components/Avatar";
import type { MausColor } from "@/lib/mascot";
import { spring } from "./motion";

/** A single mascot standing in for the art, for the moments that are about a bot rather than a thing. */
export function PixelMascot({ color = "blue", size = 64 }: { color?: MausColor; size?: number }) {
  return <MausAvatar color={color} size={size} state="idle" label="" />;
}

/** The desktop's starting mascot (its empty window while it connects): the same mark in its loading motion, for
 * every moment the phone waits on its computer to start, connect or wake. */
export function LoadingMascot({ size = 56, color = "green" }: { size?: number; color?: MausColor }) {
  return <span aria-hidden className="inline-flex shrink-0"><MausAvatar color={color} size={size} state="loading" trackPointer={false} label="" /></span>;
}

/**
 * The phone's one empty, error and waiting state: a small picture, a short title, a line that says what to do, and at
 * most one action. Used everywhere a list has nothing in it or a load failed, so they all read the same.
 */
export function EmptyState({ tako, mascot, title, body, action, secondary, tone = "empty", className }: {
  tako?: TakoPictureProps;
  mascot?: MausColor;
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
      {tako ? <TakoPicture size={96} {...tako} /> : mascot ? <PixelMascot color={mascot} /> : null}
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
