import { useEffect, useState, type MouseEvent } from "react";

export function useOptimisticSwitch(checked: boolean, disabled: boolean | undefined, onClick: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined) {
  const [pending, setPending] = useState<{ value: boolean; sawBusy: boolean } | null>(null);
  if (pending && !disabled && (pending.value === checked || pending.sawBusy)) setPending(null);
  else if (pending && disabled && !pending.sawBusy) setPending({ ...pending, sawBusy: true });
  const value = pending?.value;
  const ignored = pending !== null && !pending.sawBusy && !disabled && pending.value !== checked;
  useEffect(() => {
    if (ignored) setPending(null);
  }, [ignored]);
  useEffect(() => {
    if (value === undefined) return;
    const timer = window.setTimeout(() => setPending(null), 4000);
    return () => window.clearTimeout(timer);
  }, [value]);
  const shown = pending ? pending.value : checked;
  const saving = pending !== null && Boolean(disabled);
  return {
    checked: shown,
    disabled: disabled && pending === null,
    busy: saving,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (saving) { event.preventDefault(); return; }
      setPending({ value: !shown, sawBusy: false });
      onClick?.(event);
    },
  };
}
