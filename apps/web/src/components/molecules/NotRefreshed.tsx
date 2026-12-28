import { t } from "@/lib/i18n";
import type { Shown } from "@/state/server-data/use-read";
import { LabelAction } from "./ListRows";

export function NotRefreshed({ of: { value, failed, askAgain } }: { of: Pick<Shown<unknown>, "value" | "failed" | "askAgain"> }) {
  return value !== null && failed && <LabelAction onClick={() => void askAgain()}>{t("common.notRefreshed")}</LabelAction>;
}
