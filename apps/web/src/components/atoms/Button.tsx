import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { ChevronDown, ExternalLink } from "@/icons";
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
  tight: "h-6 px-2.5 text-small touch:h-9 touch:px-3 max-sm:text-lead touch:before:-inset-y-1",
  row: "h-7 px-3 text-label touch:h-9 max-sm:text-lead touch:before:-inset-y-1",
  lines: "min-h-7 px-3 py-0.5 text-label whitespace-normal touch:min-h-9 max-sm:text-lead touch:before:-inset-y-1",
  window: "h-8 px-3 text-label touch:h-11 touch:px-4 max-sm:text-body drawer:h-12 drawer:text-base drawer:font-medium",
  card: "h-9 px-4 text-body font-medium touch:h-11",
  page: "h-11 px-5 text-lead font-medium touch:h-12",
} as const;

const JOINED_TO_A_MENU = "rounded-e-none pe-2 active:[scale:none]!";
const ROOM_FOR_THE_ARROW = "pe-[34px] touch:pe-[52px]";
const ARROW = "w-[26px] rounded-s-none px-0 active:[scale:none]! touch:w-11 shadow-[inset_0.5px_0_0_color-mix(in_srgb,currentColor_12%,transparent)] rtl:shadow-[inset_-0.5px_0_0_color-mix(in_srgb,currentColor_12%,transparent)]";

const ICON_SIZES = { tight: "size-3", row: "size-3.5", lines: "size-3.5", window: "size-4", card: "size-4", page: "size-4.5" } as const;

export type ButtonLook = keyof typeof LOOKS;
export type ButtonSize = keyof typeof SIZES;

export type ButtonProps = BusyButtonProps & {
  look?: ButtonLook;
  size?: ButtonSize;
  icon?: ReactNode;
  opensOutside?: boolean;
  joinsMenu?: boolean | "later";
} & ({ children: string; busyLabel?: string } | { children: ReactNode; busyLabel?: undefined });

const lookOf = (look: ButtonLook, size: ButtonSize, className?: string) => cn(
  "tako-press relative inline-flex max-w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-normal not-forced-colors:outline-none forced-colors:border",
  "touch:before:absolute touch:before:inset-0 touch:before:content-['']",
  LOOKS[look], SIZES[size], className,
);

const iconCls = (size: ButtonSize) => cn("inline-flex shrink-0 [&_svg]:size-full", ICON_SIZES[size]);

export function ButtonLink({ look = "secondary", size = "window", icon, opensOutside, children, className, ...link }: Omit<ComponentProps<"a">, "href" | "style"> & { href: string } & Pick<ButtonProps, "look" | "size" | "icon" | "opensOutside">) {
  return (
    <a {...link} data-button-look={look} className={lookOf(look, size, className)}>
      {icon && <span aria-hidden="true" className={iconCls(size)}>{icon}</span>}
      <span className="min-w-0 truncate">{children}</span>
      {opensOutside && <span aria-hidden="true" className={iconCls(size)}><ExternalLink /></span>}
    </a>
  );
}

export function Button({ look = "secondary", size = "window", icon, opensOutside, joinsMenu, busyLabel, children, className, ...button }: ButtonProps) {
  return (
    <BusyButton
      {...button}
      busyLabel={busyLabel}
      data-button-look={look}
      className={lookOf(look, size, cn(joinsMenu === "later" ? ROOM_FOR_THE_ARROW : joinsMenu && JOINED_TO_A_MENU, className))}
    >
      {(busy) => {
        const hidesLabel = busy && !icon && !busyLabel;
        return (
          <>
            {icon && <span aria-hidden="true" className={iconCls(size)}>{busy ? <Spinner /> : icon}</span>}
            <span className={cn("min-w-0", size === "lines" ? "text-balance" : "truncate", hidesLabel && "opacity-0")}>
              {typeof children === "string" && busyLabel
                ? <SteadyLabel words={[children, busyLabel]}><span className="truncate">{busy ? busyLabel : children}</span></SteadyLabel>
                : children}
            </span>
            {opensOutside && <span aria-hidden="true" className={cn(iconCls(size), hidesLabel && "opacity-0")}><ExternalLink /></span>}
            {hidesLabel && <Spinner size="icon" className="absolute" />}
          </>
        );
      }}
    </BusyButton>
  );
}

export function ButtonMark({ look = "secondary", size = "row", children, className, ...mark }: Omit<ComponentProps<"span">, "style"> & Pick<ButtonProps, "look" | "size">) {
  return <span {...mark} data-button-look={look} className={lookOf(look, size, className)}>{children}</span>;
}

export function MenuArrow({ label, ...button }: Omit<BusyButtonProps, "aria-label" | "busy" | "busyLabel" | "className"> & { label: string }) {
  return (
    <BusyButton {...button} aria-label={label} title={label} data-button-look="primary" className={lookOf("primary", "card", ARROW)}>
      {() => <span aria-hidden="true" className="inline-flex"><ChevronDown size={12} /></span>}
    </BusyButton>
  );
}
