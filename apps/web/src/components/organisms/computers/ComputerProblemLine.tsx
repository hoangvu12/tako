import { useEffect } from "react";
import { Button } from "@/components/atoms/Button";
import type { ComputerFix, computerProblem } from "@/lib/computer-problem";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

export interface InlineReport { stage: "screen" | "loading" | "asleep" | "off"; detail: string | null; noComputer: boolean }

export function InlineReporter({ stage, detail, noComputer, onReport }: InlineReport & { onReport: (report: InlineReport) => void }) {
  useEffect(() => { onReport({ stage, detail, noComputer }); }, [stage, detail, noComputer, onReport]);
  return null;
}

const FIX_LABEL: Record<ComputerFix, LocaleKey> = { replace: "computer.problem.update", retry: "botPanel.ui.commonTryAgain", settings: "computer.problem.openSettings" };

export function ComputerProblemLine({ problem, name, lineShown, disabled, onFix }: {
  problem: NonNullable<ReturnType<typeof computerProblem>>; name: string; lineShown: boolean; disabled: boolean; onFix: () => void;
}) {
  return (
    <div role="alert" data-panel-problem={problem.fix} className="mt-1.5 flex min-h-7 items-center gap-2 px-1">
      <span className="min-w-0 flex-1 text-small text-ink/68">
        {lineShown ? null : t(problem.line, { name })}
      </span>
      <Button size="row" data-panel-action="fix" disabled={disabled} onClick={onFix}>{t(FIX_LABEL[problem.fix])}</Button>
    </div>
  );
}
