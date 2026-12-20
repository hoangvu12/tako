import { cn } from "@/lib/cn";
import "../../styles/docs-look.css";
import { OBJECTS, SCENES } from "./art-drawings";

export type ArtName = keyof typeof SCENES;
export type ArtObjectName = keyof typeof OBJECTS;

const WIDEST_PER_HEIGHT = 2;
const artCls = "dusk-art pointer-events-none shrink-0 select-none";

export function Art({ name, size = 56, className }: { name: ArtName; size?: number; className?: string }) {
  const { box, drawing } = SCENES[name];
  const [, , boxWidth, boxHeight] = box;
  const width = Math.min((size * boxWidth) / boxHeight, size * WIDEST_PER_HEIGHT);
  return (
    <svg viewBox={box.join(" ")} width={width} height={(width * boxHeight) / boxWidth} aria-hidden="true" data-art={name} className={cn(artCls, className)}>
      {drawing}
    </svg>
  );
}

export function ArtObject({ name, className }: { name: ArtObjectName; className?: string }) {
  const { box, drawing } = OBJECTS[name];
  return (
    <svg viewBox={box.join(" ")} aria-hidden="true" data-art={name} className={cn(artCls, className)}>
      {drawing}
    </svg>
  );
}

export function ArtState({ art, title, children, action, className, ...rest }: {
  art: ArtName;
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  role?: "alert" | "status";
  "data-art-state"?: string;
}) {
  return (
    <div {...rest} data-art-state={rest["data-art-state"] ?? ""} className={cn("group/art flex flex-col items-center gap-1 px-6 py-8 text-center", className)}>
      <Art name={art} className="mb-3" />
      <p className="text-[15px] font-semibold leading-5 tracking-[-0.01em] text-ink text-balance">{title}</p>
      {children && <p className="max-w-[340px] text-[13px] font-medium leading-[18px] text-ink-secondary text-pretty">{children}</p>}
      {action && <div className="mt-3 flex items-center gap-2">{action}</div>}
    </div>
  );
}
