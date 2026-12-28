import type { ReactNode } from "react";
import { Pressable } from "@/components/atoms/Pressable";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";

export function CreditLink({ url, className, children }: { url: string; className?: string; children: ReactNode }) {
  return (
    <Pressable onClick={() => void openExternalLink(url)}
      className={cn("rounded-square text-small text-ink-tertiary underline-offset-2 hover:underline touch:relative touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-2 touch:before:content-['']", className)}>
      {children}
    </Pressable>
  );
}
