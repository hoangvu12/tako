import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export function RefreshPrices({ message, sendAsPerson, className }: { message: string; sendAsPerson?(text: string): void; className?: string }) {
  return (
    <button type="button" disabled={!sendAsPerson} onClick={() => sendAsPerson?.(message)}
      className={cn("relative flex h-8 cursor-pointer items-center rounded-full px-3 text-[14px] leading-5 text-ink-secondary outline-none transition-colors duration-[120ms] enabled:hover:bg-ink/[0.08] enabled:active:bg-ink/[0.12] disabled:cursor-default disabled:opacity-50 touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-1.5", className)}>
      {t("cards.travel.refresh")}
    </button>
  );
}
