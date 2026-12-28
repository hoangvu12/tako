import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Pressable } from "@/components/atoms/Pressable";
import { ArrowLeft, ChevronLeft } from "../icons";

export function RoundButton({ label, onClick, children, floating = false, glass = false, className, pressed, ...data }: {
  label: string;
  onClick?: () => void;
  children: ReactNode;
  floating?: boolean;
  glass?: boolean;
  className?: string;
  pressed?: boolean;
  [data: `data-${string}`]: string | undefined;
}) {
  return (
    <Pressable
      {...data}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "mobile-press relative inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink",
        glass ? "m-glass" : floating ? "mobile-float bg-composer" : "bg-menu",
        className,
      )}
    >
      {children}
    </Pressable>
  );
}

export function BackGlyph({ size = 20, strokeWidth }: { size?: number; strokeWidth?: number }) {
  return document.documentElement.dataset.mobileApp === "android" ? <ArrowLeft size={size} strokeWidth={strokeWidth} /> : <ChevronLeft size={size} strokeWidth={strokeWidth} />;
}
