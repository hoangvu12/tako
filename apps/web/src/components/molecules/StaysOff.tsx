import { useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import { Off, useOff } from "@/components/atoms/off";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { RUNNING_WORDS } from "./drawer-look";

export function useFocusStaysInDialog(off: boolean) {
  const controls = useRef<HTMLFieldSetElement>(null);
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (!off || (focused !== document.body && !controls.current?.contains(focused))) return;
    controls.current?.closest<HTMLElement>('[aria-modal="true"]')?.focus({ preventScroll: true });
  }, [off]);
  return controls;
}

export function StaysOff({ children }: { children: ReactNode }) {
  const off = useContext(Off);
  const controls = useFocusStaysInDialog(off === true);
  return off === null ? children : <fieldset ref={controls} disabled={off} className="contents">{children}</fieldset>;
}

export function useOffReason(): string | null {
  const device = useOtherDevice();
  return useOff() && device ? t("otherDevice.offline.row", { device: device.name }) : null;
}

export function OffReason() {
  const reason = useOffReason();
  return reason && <p role="status" className={cn("m-0 mb-3", RUNNING_WORDS)}>{reason}</p>;
}
