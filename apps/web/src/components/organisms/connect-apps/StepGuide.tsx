import type { ReactNode } from "react";

import { Icon } from "@/components/atoms/icons/Icon";
import { rowCls, rowTitleCls } from "@/components/molecules/Row";
import { cn } from "@/lib/cn";

export interface GuideStep {
  key: string;
  text: string;
  done?: boolean;
  action?: ReactNode;
}

export function StepGuide({ steps, label }: { steps: readonly GuideStep[]; label: string }) {
  const current = steps.findIndex((step) => !step.done);
  return (
    <ol data-step-guide="" aria-label={label} className="m-0 list-none p-0">
      {steps.map((step, index) => {
        const state = step.done ? "done" : index === current ? "current" : "next";
        const waits = state === "next" && "opacity-[0.62]";
        return (
          <li key={step.key} data-guide-step={step.key} data-state={state} aria-current={state === "current" ? "step" : undefined} className={cn(rowCls, "min-h-0 items-start gap-x-2.5")}>
            <span aria-hidden="true" className={cn("-mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-full text-note leading-none", state === "done" ? "bg-success/[0.16] text-success" : "bg-fill text-ink-secondary", waits)}>
              {step.done ? <Icon name="check" size={11} /> : index + 1}
            </span>
            <span className={cn("flex min-w-0 flex-1 flex-col items-start gap-2", waits)}>
              <span className={cn(rowTitleCls, state === "done" && "text-ink-secondary")}>{step.text}</span>
              {state !== "done" && step.action && <span className="inline-flex flex-wrap items-center gap-2">{step.action}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
