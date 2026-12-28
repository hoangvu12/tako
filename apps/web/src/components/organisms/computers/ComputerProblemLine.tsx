import { Button } from "@/components/atoms/Button";
import type { ComputerFix } from "@/lib/computer-problem";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

const FIX_LABEL: Record<ComputerFix, LocaleKey> = { replace: "computer.problem.update", retry: "botPanel.ui.commonTryAgain", settings: "computer.problem.openSettings" };

export function ComputerProblemLine({ words, fix, disabled, onFix }: {
  words: string | null; fix: ComputerFix; disabled: boolean; onFix: () => void;
}) {
  return (
    <div role="alert" data-panel-problem={fix} className="mt-1.5 flex min-h-7 items-center gap-2 px-1">
      <span data-selectable="" className="min-w-0 flex-1 text-small text-ink/68">{words}</span>
      <Button size="row" data-panel-action="fix" disabled={disabled} onClick={onFix}>{t(FIX_LABEL[fix])}</Button>
    </div>
  );
}
