import { useEffect, useState } from "react";
import { ChevronRight, RotateCw } from "../../icons";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { t } from "@/lib/i18n";
import type { MobileConnectionRecord } from "../../../../../packages/shared/mobile-link";
import { HEADLINE, LINE, Screen } from "../onboarding/parts";
import { TakoPicture } from "@/components/molecules/TakoPicture";
import { LoadingMascot } from "../Illustration";
import { usePlatform } from "../platform";

export const RETRY_SECONDS = [5, 10, 20, 40, 60];

export function Unreachable({ record, others, attempts, trying, refused = false, onRetry, onSwitch, onRemove, onLinkAgain, onAddPlace }: {
  record: MobileConnectionRecord;
  others: MobileConnectionRecord[];
  attempts: number;
  trying: boolean;
  onRetry(): void;
  onSwitch(id: string): void;
  onRemove?(): void;
  refused?: boolean;
  onLinkAgain?(): void;
  onAddPlace?(): void;
}) {
  const wait = RETRY_SECONDS[Math.min(Math.max(attempts - 1, 0), RETRY_SECONDS.length - 1)]!;
  const [left, setLeft] = useState(wait);
  useEffect(() => {
    if (trying) return;
    setLeft(wait);
    const started = Date.now();
    const tick = setInterval(() => {
      const remaining = wait - Math.floor((Date.now() - started) / 1000);
      if (remaining <= 0) { clearInterval(tick); onRetry(); } else setLeft(remaining);
    }, 1000);
    return () => clearInterval(tick);
  }, [trying, wait, onRetry]);
  const platform = usePlatform();
  useEffect(() => {
    if (trying) return;
    window.addEventListener("online", onRetry);
    const stopResume = platform.onResume?.(onRetry);
    const stopNetwork = platform.onNetworkChange?.(onRetry);
    return () => { window.removeEventListener("online", onRetry); stopResume?.(); stopNetwork?.(); };
  }, [trying, onRetry, platform]);

  return (
    <main className="tako-mobile relative flex size-full flex-col overflow-hidden bg-app text-ink" aria-busy={trying}>
      <Screen art={<TakoPicture look="laptop" state="sad" size={96} />} actions={<>
        <Button look="primary" size="page" icon={<RotateCw />} busy={trying} onClick={onRetry} className="w-full">{t("mobile.onboarding.retry")}</Button>
        {refused
          ? onLinkAgain && <Button look="quiet" data-testid="mobile-refused-link" onClick={onLinkAgain} className="w-full">{t("mobile.refused.linkAgain")}</Button>
          : onAddPlace && <Button size="page" data-testid="mobile-unreachable-add" onClick={onAddPlace} className="w-full">{t("mobile.unreachable.otherPlace")}</Button>}
        {onRemove && <Button look="quiet" data-testid={refused ? "mobile-refused-remove" : "mobile-unreachable-remove"} onClick={onRemove} className="w-full">{t("mobile.gone.remove")}</Button>}
      </>}>
        <h1 className={HEADLINE}>{t("mobile.unreachable.title", { name: record.label })}</h1>
        <p className={LINE}>{t(refused ? "mobile.refused.body" : "mobile.unreachable.body")}</p>
        <p role="status" className="mt-4 flex min-h-6 items-center justify-center gap-2 text-[15px] font-medium text-ink-secondary">
          {trying ? <><LoadingMascot size={22} />{t("mobile.unreachable.trying")}</> : t("mobile.unreachable.next", { seconds: left })}
        </p>
        {others.length > 0 && (
          <div className="mt-8 w-full max-w-[320px] text-left">
            <p className="px-1 pb-2 text-[15px] font-semibold text-ink-secondary">{t("mobile.unreachable.others")}</p>
            <div className="overflow-hidden rounded-[18px] bg-ink/[0.05]">
              {others.map((other) => (
                <Pressable key={other.id} onClick={() => onSwitch(other.id)} className="mobile-row flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left text-[17px] font-semibold text-ink">
                  <span className="min-w-0 flex-1 truncate">{other.label}</span>
                  <ChevronRight aria-hidden size={18} className="shrink-0 text-ink-tertiary" />
                </Pressable>
              ))}
            </div>
          </div>
        )}
      </Screen>
    </main>
  );
}
