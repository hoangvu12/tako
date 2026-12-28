import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { BusyButton, type BusyButtonProps } from "./BusyButton";
import { Spinner } from "./Spinner";
import { HALFWAY_TO_A_NEIGHBOUR, NOT_INTO_A_NEIGHBOUR } from "./touch-area";

const LOOKS = {
  quiet: "text-ink-secondary ready:hover:bg-fill ready:hover:text-ink keyboard:text-ink ready:active:bg-fill-hover aria-expanded:bg-fill aria-expanded:text-ink aria-pressed:bg-fill aria-pressed:text-ink off:text-ink-off",
  filled: "bg-fill text-ink ready:hover:bg-fill-hover ready:active:bg-fill-pressed aria-expanded:bg-fill-hover aria-pressed:bg-fill-pressed off:text-ink-off",
  muted: "bg-fill text-ink/56 ready:hover:bg-fill-hover ready:hover:text-ink keyboard:text-ink ready:active:bg-fill-pressed aria-expanded:bg-fill-hover aria-expanded:text-ink aria-pressed:bg-fill-pressed aria-pressed:text-ink off:text-ink-off",
  floating: "border-[0.5px] border-edge bg-composer text-ink ready:hover:bg-linear-to-b ready:hover:from-fill ready:hover:to-fill aria-expanded:bg-linear-to-b aria-expanded:from-fill aria-expanded:to-fill aria-pressed:bg-linear-to-b aria-pressed:from-fill-pressed aria-pressed:to-fill-pressed aria-pressed:ready:hover:from-fill-pressed aria-pressed:ready:hover:to-fill-pressed off:text-ink-off",
  primary: "[--focus-tint:var(--color-focus-on-primary)] bg-primary text-primary-ink ready:hover:bg-primary-hover off:bg-fill-pressed off:text-ink-off",
  bot: "[--focus-tint:color-mix(in_srgb,var(--bot-button-ink)_30%,transparent)] bg-(--bot-button) text-(--bot-button-ink) ready:hover:bg-(--bot-button-hover) ready:active:bg-(--bot-button-pressed) off:bg-fill-pressed off:text-ink-off",
  danger: "bg-danger-fill text-danger-ink ready:hover:bg-danger-fill-hover off:bg-fill-pressed off:text-ink-off",
} as const;

const OPEN_ON_A_RAISED_BAR = "in-data-raised:aria-expanded:bg-fill-pressed";

const SIZES = { tight: "size-6", row: "size-7", window: "size-8", corner: "size-8 drawer:size-11 drawer:bg-menu drawer:text-ink drawer:[&_.ui-icon]:size-4.5", card: "size-9", large: "size-10", page: "size-11 touch:size-12", day: `size-8 touch:size-9 ${HALFWAY_TO_A_NEIGHBOUR}` } as const;

export type IconButtonLook = keyof typeof LOOKS;
export type IconButtonSize = keyof typeof SIZES;

export type IconButtonProps = Omit<BusyButtonProps, "aria-label" | "aria-pressed"> & {
  label: string;
  look?: IconButtonLook;
  size?: IconButtonSize;
  pressed?: boolean;
  children: ReactNode;
} & ({ square?: false } | { square: true; size: "tight" | "row" | "large" });

const lookOf = (look: IconButtonLook, size: IconButtonSize, square: boolean, className?: string) => cn(
  "tako-press relative inline-flex shrink-0 items-center justify-center not-forced-colors:outline-none forced-colors:border forced-colors:aria-pressed:border-3",
  "touch:before:absolute touch:before:inset-[calc((100%-44px)/2)] touch:before:content-['']", NOT_INTO_A_NEIGHBOUR,
  LOOKS[look], OPEN_ON_A_RAISED_BAR, SIZES[size], square ? "rounded-square" : "rounded-full", className,
);

export function IconLink({ label, title = label, look = "quiet", size = "window", children, className, ...link }: Omit<ComponentProps<"a">, "href" | "style" | "aria-label"> & { href: string } & Pick<IconButtonProps, "label" | "look" | "size" | "children">) {
  return (
    <a {...link} aria-label={label} title={title} data-button-look={look} className={lookOf(look, size, false, className)}>
      <span aria-hidden="true" className="inline-flex">{children}</span>
    </a>
  );
}

export function IconButton({ label, title = label, look = "quiet", size = "window", square = false, pressed, children, className, ...button }: IconButtonProps) {
  return (
    <BusyButton
      {...button}
      aria-label={label}
      title={title}
      aria-pressed={pressed}
      data-button-look={look}
      className={lookOf(look, size, square, className)}
    >
      {(busy) => busy ? <Spinner size={size === "tight" ? "text" : "icon"} /> : <span aria-hidden="true" className="inline-flex">{children}</span>}
    </BusyButton>
  );
}
