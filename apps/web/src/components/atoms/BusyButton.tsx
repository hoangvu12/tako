import { useEffect, type CSSProperties, type ReactNode } from "react";
import { announce } from "@ui-sdk/core";
import { Button as ButtonPart, type ButtonProps as ButtonPartProps } from "@ui-sdk/react/button";
import { t } from "@/lib/i18n";

const QUIET_WAIT_MS = 1000;

type NotForCallers = "children" | "className" | "style" | "debug" | "focusableWhenDisabled" | "pendingAnnouncement";

export interface BusyButtonProps extends Omit<ButtonPartProps, NotForCallers> {
  busy?: boolean;
  busyLabel?: string;
  className?: string;
}

export function BusyButton({ busy = false, busyLabel = t("loading.status"), disabled, children, ...button }: BusyButtonProps & {
  style?: CSSProperties;
  children: (busy: boolean) => ReactNode;
}) {
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => announce(busyLabel), QUIET_WAIT_MS);
    return () => clearTimeout(timer);
  }, [busy, busyLabel]);
  return (
    <ButtonPart
      {...button}
      {...(busy ? { "aria-busy": true, "data-busy": "" } : {})}
      disabled={disabled || busy}
      focusableWhenDisabled={busy}
      pendingAnnouncement={busyLabel}
    >
      {({ pending }) => children(busy || pending)}
    </ButtonPart>
  );
}
