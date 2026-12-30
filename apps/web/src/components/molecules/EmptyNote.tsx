import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { TakoPicture, type TakoPictureProps } from "./TakoPicture";

const LOOKS = {
  inside: { box: "gap-1", titled: "px-6 py-8", picture: 72, art: "mb-3", title: "text-[15px] leading-5 tracking-[-0.01em]", words: "text-label max-w-[340px] font-medium", action: "mt-3 flex items-center gap-2" },
  page: { box: "mx-auto w-full max-w-[300px] gap-1.5", titled: "px-6 py-10", picture: 96, art: "mb-3.5", title: "text-[18px] leading-6", words: "text-lead", action: "mt-4.5 flex flex-col items-center gap-2" },
} as const;

export function EmptyNote({ look = "inside", tako, picture, title, children, action, className, ...rest }: {
  look?: keyof typeof LOOKS;
  tako?: TakoPictureProps;
  picture?: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  role?: "status" | "alert";
  "data-panel-empty"?: string;
}) {
  const size = LOOKS[look];
  const shown = tako ? <TakoPicture size={size.picture} {...tako} /> : picture;
  return (
    <div {...rest} className={cn("flex flex-col items-center text-center", size.box, title ? size.titled : "p-4", className)}>
      {shown && <span data-empty-picture="" className={cn("flex", size.art)}>{shown}</span>}
      {title && <p className={cn("font-semibold text-ink text-balance", size.title)}>{title}</p>}
      {children && <p className={cn("text-pretty", title ? cn("text-ink-secondary", size.words) : "text-label tracking-[0.015em] text-ink/[0.56]")}>{children}</p>}
      {action && <div className={size.action}>{action}</div>}
    </div>
  );
}

export function Gone({ children }: { children: string }) {
  return <EmptyNote role="status" className="m-auto">{children}</EmptyNote>;
}
