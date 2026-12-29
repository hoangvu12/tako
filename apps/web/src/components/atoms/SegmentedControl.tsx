import { useRef, type CSSProperties, type ReactNode } from "react";
import { SegmentedControl as SegmentedControlPart, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { cn } from "@/lib/cn";
import { useSystemSegments } from "@/lib/system-segments";
import { FRONT_EDGE_LEADS, slidingFill } from "./sliding-fill";

export interface Segment<V extends string> {
  value: V;
  label: ReactNode;
  hint?: string;
  disabled?: boolean;
}

export function SegmentedControl<V extends string>({ value, onValueChange, options, label, width = "fit", disabled, className }: {
  value: V | null;
  onValueChange: (value: V) => void;
  options: readonly Segment<V>[];
  label: string;
  width?: "fit" | "equal";
  disabled?: boolean;
  className?: string;
}) {
  const room = useRef<HTMLDivElement>(null);
  const chosen = options.findIndex((option) => option.value === value);
  const phoneCanDraw = options.every((option) => typeof option.label === "string" && !option.disabled);
  const drawnByPhone = useSystemSegments(room, { options, value, plain: phoneCanDraw, selected: chosen, label, disabled }, onValueChange);
  const place = width === "equal" ? "grid auto-cols-fr grid-flow-col" : "inline-flex";

  const hasManyInOneRow = width === "equal" && options.length > 4;

  if (drawnByPhone) {
    return (
      <div ref={room} aria-hidden="true" data-segmented-room="" className={cn(place, "invisible h-9 shrink-0 items-center", className)}>
        {options.map((option) => <span key={option.value} className="whitespace-nowrap px-3.5 text-center text-lead font-medium">{option.label}</span>)}
      </div>
    );
  }
  return (
    <SegmentedControlPart
      ref={room}
      aria-label={label}
      value={value}
      onValueChange={(next) => next !== null && onValueChange(next as V)}
      disabled={disabled}
      data-segmented={chosen < 0 ? undefined : ""}
      style={{ "--seg-count": options.length, "--seg-index": Math.max(0, chosen) } as CSSProperties}
      className={cn(place, "relative isolate shrink-0 items-center gap-0.5 rounded-full bg-fill p-0.5 forced-colors:border", disabled && "opacity-50", className)}
    >
      <SegmentedControlIndicator
        data-segmented-pill=""
        style={slidingFill("segmented-control-indicator")}
        className={cn("segmented-fill -z-10 rounded-full forced-colors:border", FRONT_EDGE_LEADS)}
      />
      {options.map((option) => (
        <SegmentedControlItem
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          data-value={option.value}
          title={option.hint}
          className={cn("tako-press relative h-6 min-w-0 rounded-full px-2.5 text-label leading-6 text-ink-secondary not-forced-colors:outline-none ready:hover:text-ink keyboard:text-ink data-checked:text-ink touch:h-8 max-sm:text-lead touch:leading-8 touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-1.5 touch:before:content-['']", hasManyInOneRow ? "touch:px-1" : "touch:px-3.5")}
        >
          <span className="block truncate">{option.label}</span>
        </SegmentedControlItem>
      ))}
    </SegmentedControlPart>
  );
}
