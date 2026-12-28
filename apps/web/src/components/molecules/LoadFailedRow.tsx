import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { rowCls } from "./ListRows";

export function LoadFailedRow({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className={rowCls}>
      <span role="alert" data-row-note="" className="min-w-0 flex-1 text-[13px] leading-[18px] text-ink-secondary">{text}</span>
      <Button size="row" onClick={onRetry}>{t("usage.graph.retry")}</Button>
    </div>
  );
}
