import { cn } from "@/lib/cn";
import type { TakoBodyId, TakoLookId } from "../../../../../packages/shared/tako-looks";
import { MausAvatar, type MausAvatarProps } from "../Avatar";

export type TakoPictureProps = { look: TakoLookId; body?: TakoBodyId; state?: MausAvatarProps["state"]; size?: number };

export function TakoPicture({ size = 72, ...tako }: TakoPictureProps) {
  return <MausAvatar {...tako} color="lavender" size={size} animated={false} />;
}

export function EmptyNote({ tako, title, children, action, className, ...rest }: {
  tako?: TakoPictureProps;
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  "data-panel-empty"?: string;
}) {
  return (
    <div {...rest} className={cn("flex flex-col items-center gap-1 px-6 py-8 text-center", className)}>
      {tako && <span data-empty-picture="" className="mb-3 flex"><TakoPicture {...tako} /></span>}
      <p className="text-[15px] font-semibold leading-5 tracking-[-0.01em] text-ink text-balance">{title}</p>
      {children && <p className="max-w-[340px] text-[13px] font-medium leading-[18px] text-ink-secondary text-pretty">{children}</p>}
      {action && <div className="mt-3 flex items-center gap-2">{action}</div>}
    </div>
  );
}
