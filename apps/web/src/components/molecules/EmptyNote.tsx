import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { TakoPicture, type TakoPictureProps } from "./TakoPicture";

export function EmptyNote({ tako, title, children, action, className, ...rest }: {
  tako?: TakoPictureProps;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  role?: "status" | "alert";
  "data-panel-empty"?: string;
}) {
  return (
    <div {...rest} className={cn("flex flex-col items-center gap-1 text-center", title ? "px-6 py-8" : "p-4", className)}>
      {tako && <span data-empty-picture="" className="mb-3 flex"><TakoPicture {...tako} /></span>}
      {title && <p className="text-[15px] font-semibold leading-5 tracking-[-0.01em] text-ink text-balance">{title}</p>}
      {children && <p className={cn("text-label text-pretty", title ? "max-w-[340px] font-medium text-ink-secondary" : "tracking-[0.015em] text-ink/[0.56]")}>{children}</p>}
      {action && <div className="mt-3 flex items-center gap-2">{action}</div>}
    </div>
  );
}

export function Gone({ children }: { children: string }) {
  return <EmptyNote role="status" className="m-auto">{children}</EmptyNote>;
}
