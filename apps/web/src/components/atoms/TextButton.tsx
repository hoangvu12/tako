import { cn } from "@/lib/cn";
import type { ComponentProps, ReactNode } from "react";
import { ExternalLink } from "@/icons";
import { BusyButton, type BusyButtonProps } from "./BusyButton";
import { Spinner } from "./Spinner";

const LOOKS = {
  quiet: "text-ink-secondary ready:hover:text-ink keyboard:text-ink",
  accent: "text-accent-text",
  danger: "text-danger",
} as const;

const SIZES = { small: "text-small", label: "text-label max-sm:text-lead", inline: "" } as const;

const PRESS_AREA = "before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] touch:before:-inset-y-3.5";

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
        PRESS_AREA, LOOKS[look], SIZES[size], className,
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

const LINK_LOOKS = {
  quiet: "text-ink-secondary underline ready:hover:text-ink",
  accent: cn("relative inline-flex max-w-full items-center gap-1 text-accent-text ready:hover:underline keyboard:underline", PRESS_AREA),
} as const;

export function TextLink({ look = "quiet", size = "inline", opensOutside, children, className, ...link }: Omit<ComponentProps<"a">, "style"> & {
  look?: keyof typeof LINK_LOOKS;
  size?: keyof typeof SIZES;
  opensOutside?: boolean;
}) {
  return (
    <a {...link} className={cn("rounded-square underline-offset-2 not-forced-colors:outline-none", LINK_LOOKS[look], SIZES[size], className)}>
      {children}
      {opensOutside && <ExternalLink size={11} aria-hidden="true" className="shrink-0" />}
    </a>
  );
}
