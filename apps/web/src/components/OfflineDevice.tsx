import { createContext, useContext, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import type { Bot, Group, Message } from "@/state/store";
import { CloudOff } from "../icons";

export function OfflineLine({ name }: { name: string }) {
  const device = useOtherDevice();
  if (!device?.offline) return null;
  return <OfflineText name={name} device={device.name} />;
}

export function OfflineText({ name, device }: { name: string; device: string }) {
  return (
    <p role="status" data-device-offline-line="" className="mb-3 flex items-start justify-center gap-2 px-2 pt-2 text-[13px] leading-[18px] text-ink-secondary">
      <CloudOff size={16} aria-hidden="true" className="mt-px shrink-0" />
      <span className="min-w-0">{t("otherDevice.offline.settings", { name, device })}</span>
    </p>
  );
}

export function OfflineInMenu({ of }: { of: Pick<Bot | Group, "device"> }) {
  return <p role="status" className="m-0 px-2 py-1.5 text-[12px] leading-4 text-ink-secondary">{t("otherDevice.offline.row", { device: of.device?.name ?? "" })}</p>;
}

const ASKS: ReadonlySet<Message["kind"]> = new Set(["options", "secret", "signin", "connector", "ui"]);
export const asksPerson = (message: Pick<Message, "kind" | "offer" | "setupSuggestion">) => ASKS.has(message.kind) || Boolean(message.offer || message.setupSuggestion);

const Off = createContext<boolean | null>(null);
export const useOff = () => useContext(Off) === true;

/** Chrome drops the focus of a control that is turned off, and Escape would then go to the screen under the dialog. */
function useFocusStaysInDialog(off: boolean) {
  const controls = useRef<HTMLFieldSetElement>(null);
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (!off || (focused !== document.body && !controls.current?.contains(focused))) return;
    controls.current?.closest<HTMLElement>('[aria-modal="true"]')?.focus({ preventScroll: true });
  }, [off]);
  return controls;
}

export function OffWhen({ off, className, children }: { off: boolean | undefined; className?: string; children: ReactNode }) {
  const around = useOff();
  const controls = useFocusStaysInDialog(off === true);
  return (
    <Off value={around || off === true}>
      <fieldset ref={controls} disabled={off} className={off ? cn("m-0 min-w-0 border-0 p-0 has-[button,input,textarea,select]:opacity-50", className) : "contents"}>{children}</fieldset>
    </Off>
  );
}

/** A disabled fieldset does not reach what React draws in a portal, so a dialog opened from inside `OffWhen` wraps its controls in this. */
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
  return reason && <p role="status" className="m-0 mb-3 px-2.5 text-[13px] leading-[18px] text-ink-secondary">{reason}</p>;
}

export function useCloseWhenOff(open: boolean, close: (refocus: boolean) => void): void {
  const off = useOff();
  useEffect(() => { if (off && open) close(false); }, [off, open, close]);
}

export function OffWhileOffline({ children }: { children: ReactNode }) {
  return <OffWhen off={useOtherDevice()?.offline}>{children}</OffWhen>;
}
