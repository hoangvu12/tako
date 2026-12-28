import type { ReactNode } from "react";

import { Icon } from "@/components/atoms/icons/Icon";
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
    <ol data-step-guide="" aria-label={label} className="m-0 list-none px-0 py-1">
      {steps.map((step, index) => {
        const state = step.done ? "done" : index === current ? "current" : "next";
        return (
          <li key={step.key} data-guide-step={step.key} data-state={state} aria-current={state === "current" ? "step" : undefined}
            className={cn("grid grid-cols-[20px_minmax(0,1fr)] items-start gap-2.5 px-3.5 py-[7px]", state === "next" && "opacity-[0.62]")}>
            <span aria-hidden="true" className={cn("-mt-px inline-flex size-5 items-center justify-center rounded-full text-note leading-none", state === "done" ? "bg-success/[0.16] text-success" : "bg-control text-ink-secondary")}>
              {step.done ? <Icon name="check" size={11} /> : index + 1}
            </span>
            <span className="flex min-w-0 flex-col items-start gap-2">
              <span className={cn(state === "done" && "text-ink-secondary")}>{step.text}</span>
              {state !== "done" && step.action && <span className="inline-flex flex-wrap items-center gap-2">{step.action}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
