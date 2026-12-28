import { Button } from "@/components/atoms/Button";
import { t } from "@/lib/i18n";

export function RefreshPrices({ message, sendAsPerson, className = "mt-4 touch:mt-2" }: { message: string; sendAsPerson?(text: string): void; className?: string }) {
  return <Button look="quiet" size="row" disabled={!sendAsPerson} onClick={() => sendAsPerson?.(message)} className={className}>{t("cards.travel.refresh")}</Button>;
}
