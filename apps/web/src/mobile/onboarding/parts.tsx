import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ChevronLeft, CircleAlert, X } from "../../icons";
import { t } from "@/lib/i18n";
import { dur, ease } from "../motion";
import { IconButton } from "@/components/atoms/IconButton";

export const HEADLINE = "text-[26px] font-semibold leading-[1.15] tracking-tight text-ink";
export const LINE = "mx-auto mt-2.5 max-w-[310px] text-[16px] leading-[1.5] text-ink-secondary";

export function StepPane({ id, children }: { id: string; children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.div key={id} data-step={id} className="absolute inset-0 flex flex-col"
      initial={{ opacity: 0, y: reduced ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduced ? 0 : -4, transition: { duration: dur.fast } }}
      transition={{ duration: dur.base, ease: ease.out }}>
      {children}
    </motion.div>
  );
}

export function Screen({ top, art, children, actions }: { top?: ReactNode; art?: ReactNode; children: ReactNode; actions: ReactNode }) {
  return (
    <>
      <div className="mobile-screen-top flex h-[calc(var(--m-safe-top)+60px)] shrink-0 items-end px-4 pb-2">{top}</div>
      <div className={`flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-7 text-center justify-center ${actions ? "" : "pb-[calc(max(var(--m-kb,0px),var(--m-safe-bottom))+16px)]"}`}>
        {art && <div className="mb-7 flex justify-center">{art}</div>}
        {children}
      </div>
      {actions && <div className="flex shrink-0 flex-col items-center gap-2 px-6 pb-[calc(max(var(--m-kb,0px),var(--m-safe-bottom))+16px)] pt-4">{actions}</div>}
    </>
  );
}

export function BackButton({ onClick, close = false }: { onClick: () => void; close?: boolean }) {
  const label = t(close ? "mobile.sheet.close" : "mobile.sheet.back");
  return (
    <IconButton look="filled" size="large" label={label} onClick={onClick}>
      {close ? <X size={20} /> : <ChevronLeft size={21} />}
    </IconButton>
  );
}

export function ErrorLine({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div role="alert" className="mt-3 flex w-full items-start gap-2 text-left text-lead leading-[1.45] text-danger">
      <CircleAlert size={18} aria-hidden className="mt-px shrink-0" />
      <div className="min-w-0 flex-1">{children}{action && <div>{action}</div>}</div>
    </div>
  );
}
