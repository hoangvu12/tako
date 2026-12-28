import { cn } from "@/lib/cn";
import { rowCls } from "./Row";

const lineCls = "flex items-center";
const barCls = "rounded-md bg-ink/[0.06]";

export function HeldPlaces({ count, twoLines = false }: { count: number; twoLines?: boolean }) {
  return Array.from({ length: count }, (_, row) => (
    <li key={`held ${count - row}`} aria-hidden="true" data-held-place="">
      <div className={cn(rowCls, "motion-safe:animate-pulse")}>
        <span className="size-6 shrink-0 rounded-full bg-ink/[0.06]" />
        <span className="text-[13px] leading-[18px]">
          <span {...(twoLines ? { "data-row-title": "" } : {})} className={lineCls}>&nbsp;<span className={cn(barCls, "h-3 w-24")} /></span>
          {twoLines && <span data-row-hint="" className={cn(lineCls, "text-[12px] leading-4")}>&nbsp;<span className={cn(barCls, "h-2.5 w-32")} /></span>}
        </span>
      </div>
    </li>
  ));
}

export function RoomBelow({ rows, twoLines }: { rows: number; twoLines?: boolean }) {
  return rows > 0 && (
    <ul aria-hidden="true" className="invisible order-last m-0 flex flex-col gap-(--group-gap,0px) pt-(--group-gap,0px)">
      <HeldPlaces count={rows} twoLines={twoLines} />
    </ul>
  );
}
