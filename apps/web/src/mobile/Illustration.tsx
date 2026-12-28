import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Button } from "@/components/atoms/Button";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import type { TakoPictureProps } from "@/components/molecules/TakoPicture";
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
      data-empty-state={tone}
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...spring.settle, opacity: { duration: 0.2 } }}
    >
      <EmptyNote
        look="page"
        role={tone === "error" ? "alert" : undefined}
        tako={tako}
        picture={mascot && <TakoAvatar color={mascot} size={64} state="idle" label="" />}
        title={title}
        className={className}
        action={action && <>
          <Button look="primary" icon={action.icon} onClick={action.onClick}>{action.label}</Button>
          {secondary && <Button look="quiet" onClick={secondary.onClick}>{secondary.label}</Button>}
        </>}
      >
        {body}
      </EmptyNote>
    </motion.div>
  );
}
