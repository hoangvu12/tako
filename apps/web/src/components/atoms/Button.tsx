import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { SteadyLabel } from "./SteadyLabel";
import { BusyButton, type BusyButtonProps } from "./BusyButton";
import { Spinner } from "./Spinner";

const LOOKS = {
  primary: "[--focus-tint:var(--color-focus-on-primary)] bg-primary text-primary-ink ready:hover:bg-primary-hover off:bg-fill-pressed off:text-ink-off",
  secondary: "bg-fill text-ink ready:hover:bg-fill-hover ready:active:bg-fill-pressed off:text-ink-off",
  quiet: "text-ink-secondary ready:hover:bg-fill ready:hover:text-ink keyboard:text-ink ready:active:bg-fill-hover off:text-ink-off",
  danger: "bg-danger-fill text-danger-ink ready:hover:bg-danger-fill-hover off:bg-fill-pressed off:text-ink-off",
} as const;

const SIZES = {
  row: "h-7 px-3 text-label touch:h-9 touch:text-lead touch:before:-inset-y-1",
  window: "h-8 px-3 text-label touch:h-11 touch:px-4 touch:text-body",
  card: "h-9 px-4 text-body font-medium touch:h-11",
} as const;

const ICON_SIZES = { row: "size-3.5", window: "size-4", card: "size-4" } as const;

export type ButtonLook = keyof typeof LOOKS;
export type ButtonSize = keyof typeof SIZES;

export type ButtonProps = BusyButtonProps & {
  look?: ButtonLook;
  size?: ButtonSize;
  icon?: ReactNode;
} & ({ children: string; busyLabel?: string } | { children: ReactNode; busyLabel?: undefined });

export function Button({ look = "secondary", size = "window", icon, busyLabel, children, className, ...button }: ButtonProps) {
  return (
    <BusyButton
      {...button}
      busyLabel={busyLabel}
      data-button-look={look}
      className={cn(
        "tako-press relative inline-flex max-w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-normal not-forced-colors:outline-none forced-colors:border",
        "touch:before:absolute touch:before:inset-0 touch:before:content-['']",
        LOOKS[look], SIZES[size], className,
      )}
    >
      {(busy) => {
        const hidesLabel = busy && !icon && !busyLabel;
        return (
          <>
            {icon && <span aria-hidden="true" className={cn("inline-flex shrink-0 [&_svg]:size-full", ICON_SIZES[size])}>{busy ? <Spinner /> : icon}</span>}
            <span className={cn("min-w-0 truncate", hidesLabel && "opacity-0")}>
              {typeof children === "string" && busyLabel
                ? <SteadyLabel words={[children, busyLabel]}><span className="truncate">{busy ? busyLabel : children}</span></SteadyLabel>
                : children}
            </span>
            {hidesLabel && <Spinner size="icon" className="absolute" />}
          </>
        );
      }}
    </BusyButton>
  );
}
