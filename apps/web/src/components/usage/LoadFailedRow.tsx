import { t } from "@/lib/i18n";
import { rowCls } from "../ListRows";

/** A usage card that couldn't load: one calm line and try again. */
export function LoadFailedRow({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className={rowCls}>
      <span role="alert" data-row-note="" className="min-w-0 flex-1 text-[13px] leading-[18px] text-ink-secondary">{text}</span>
      <button type="button" onClick={onRetry} className="ui-button">{t("usage.graph.retry")}</button>
    </div>
  );
}
