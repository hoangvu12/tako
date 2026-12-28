import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { BusyButton, type BusyButtonProps } from "./BusyButton";

const LOOKS = {
  plain: "",
  row: "w-full text-start ready:hover:bg-ink/[0.035] ready:active:bg-ink/[0.05] off:opacity-45",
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
