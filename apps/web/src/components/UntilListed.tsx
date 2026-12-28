import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Shown } from "@/state/server-data/use-read";
import { LabelAction, rowCls } from "./ListRows";
import { LoadFailedRow } from "./usage/LoadFailedRow";

type Listed = Pick<Shown<unknown>, "value" | "failed" | "askAgain">;

const TWO_LINES = "min-h-12";

export function UntilListed({ of: { failed, askAgain } }: { of: Listed }) {
  if (failed) return <LoadFailedRow text={t("common.loadFailed")} onRetry={() => void askAgain()} />;
  return <div aria-busy="true" className={cn(rowCls, TWO_LINES)} />;
}

export function ListNotRefreshed({ of: { value, failed, askAgain } }: { of: Listed }) {
  return value !== null && failed ? <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction> : null;
}
