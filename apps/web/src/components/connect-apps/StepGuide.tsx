import type { ReactNode } from "react";

import { Icon } from "../Icon";

export interface GuideStep {
  key: string;
  /** One short line: what to do. */
  text: string;
  done?: boolean;
  /** The button, link or field that does it. */
  action?: ReactNode;
  /** Data attributes a caller marks the step with. */
  attrs?: Record<`data-${string}`, string>;
}

/** Numbered steps, each one plain line with the one thing to click or type under it. The first step not done is the
 * current one. */
export function StepGuide({ steps, label }: { steps: readonly GuideStep[]; label: string }) {
  const current = steps.findIndex((step) => !step.done);
  return (
    <div className="ca-guide" data-step-guide="">
      <ol className="ca-guide-steps" aria-label={label}>
        {steps.map((step, index) => {
          const state = step.done ? "done" : index === current ? "current" : "next";
          return (
            <li key={step.key} {...step.attrs} className="ca-guide-step" data-guide-step={step.key} data-state={state} aria-current={state === "current" ? "step" : undefined}>
              <span className="ca-guide-number" aria-hidden="true">{step.done ? <Icon name="check" size={11} /> : index + 1}</span>
              <span className="ca-guide-body">
                <span className="ca-guide-text">{step.text}</span>
                {state !== "done" && step.action && <span className="ca-guide-action">{step.action}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
