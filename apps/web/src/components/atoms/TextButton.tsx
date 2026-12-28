import { cn } from "@/lib/cn";
import type { ComponentProps, ReactNode } from "react";
import { BusyButton, type BusyButtonProps } from "./BusyButton";
import { Spinner } from "./Spinner";

const LOOKS = {
  quiet: "text-ink-secondary ready:hover:text-ink keyboard:text-ink",
  accent: "text-accent-text",
  danger: "text-danger",
} as const;

const SIZES = { small: "text-small", label: "text-label max-sm:text-lead", inline: "" } as const;

export function TextButton({ look = "quiet", size = "label", children, className, ...button }: BusyButtonProps & {
  look?: keyof typeof LOOKS;
  size?: keyof typeof SIZES;
  children: ReactNode;
}) {
  return (
    <BusyButton
      {...button}
      className={cn(
        "tako-press relative inline-flex max-w-full shrink-0 items-center justify-center rounded-square px-1.5 py-px not-forced-colors:outline-none ready:hover:bg-fill off:text-ink-off",
        "before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] touch:before:-inset-y-3.5",
        LOOKS[look], SIZES[size], className,
      )}
    >
      {(busy) => (
        <>
          <span className={cn("min-w-0 truncate", busy && "opacity-0")}>{children}</span>
          {busy && <Spinner size="note" className="absolute" />}
        </>
      )}
    </BusyButton>
  );
}

export function TextLink({ className, ...link }: Omit<ComponentProps<"a">, "style">) {
  return <a {...link} className={cn("rounded-square text-ink-secondary underline underline-offset-2 not-forced-colors:outline-none ready:hover:text-ink", className)} />;
}
