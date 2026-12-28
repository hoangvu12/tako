import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { BusyButton, type BusyButtonProps } from "./BusyButton";

const LOOKS = {
  plain: "",
  row: "w-full text-start ready:hover:bg-(--row-hover,color-mix(in_srgb,var(--color-ink)_3.5%,transparent)) ready:active:bg-(--row-press,color-mix(in_srgb,var(--color-ink)_5%,transparent)) off:opacity-45",
} as const;

export function Pressable({ look = "plain", children, className, ...button }: BusyButtonProps & {
  look?: keyof typeof LOOKS;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <BusyButton {...button} className={cn("cursor-pointer not-forced-colors:outline-none disabled:cursor-default", LOOKS[look], className)}>
      {() => children}
    </BusyButton>
  );
}
