import { Fragment, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from "react";
import { Pressable } from "@/components/atoms/Pressable";
import { useMenuMotion, useRoomHeldFromFirstWait } from "@/components/molecules/MenuMotion";
import { HEADING, LIST, popupRow } from "@/components/molecules/popup-look";
import { cn } from "@/lib/cn";

export interface SuggestionRow {
  id: string;
  name: string;
  icon: (highlighted: boolean) => ReactNode;
  heading?: string;
  tag?: string;
  description?: string;
  kind?: string;
  isRetry?: boolean;
}

export interface SuggestionKeys {
  takesKey(event: KeyboardEvent): boolean;
  noteTyped(): void;
}

const LOOKS = {
  commands: { size: "max-h-80 w-80", heldSize: "min-h-80", fold: "line-clamp-2 break-words" },
  mentions: { size: "max-h-72 w-72", heldSize: "min-h-72", fold: "block truncate" },
} as const;

const always = () => true;
const nothing = () => {};

export function SuggestionList<Row extends SuggestionRow>({ keys, look, label, title, trigger, rows, isWaiting, isNarrowed, onPick, onClose, onMoved = nothing, onTyped, enterTakes = always }: {
  keys: Ref<SuggestionKeys>;
  look: keyof typeof LOOKS;
  label: string;
  title?: string;
  trigger: string | null;
  rows: readonly Row[];
  isWaiting: boolean;
  isNarrowed: boolean;
  onPick: (row: Row) => void;
  onClose: () => void;
  onMoved?: () => void;
  onTyped: (rowsShown: boolean) => void;
  enterTakes?: (row: Row) => boolean;
}) {
  const open = rows.length > 0;
  const motion = useMenuMotion(open);
  const holdsRoom = useRoomHeldFromFirstWait(motion.shown, isWaiting) && (isWaiting || !isNarrowed);
  const shownFor = open ? trigger : null;
  const [marked, setMarked] = useState({ shownFor, index: 0, byPerson: false });
  if (marked.shownFor !== shownFor) setMarked({ shownFor, index: 0, byPerson: false });
  const highlight = marked.shownFor === shownFor ? Math.max(0, Math.min(marked.index, rows.length - 1)) : 0;
  const isMarked = (row: Row, index: number) => index === highlight && (!row.isRetry || marked.byPerson);
  const mark = (index: number) => { onMoved(); setMarked({ shownFor, index, byPerson: true }); };
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [highlight, open]);

  useImperativeHandle(keys, () => ({
    noteTyped: () => onTyped(open),
    takesKey: (event) => {
      if (!open) return false;
      const row = rows[highlight]!;
      if (event.key === "ArrowDown") mark((highlight + 1) % rows.length);
      else if (event.key === "ArrowUp") mark((highlight - 1 + rows.length) % rows.length);
      else if (isMarked(row, highlight) && (event.key === "Tab" || (event.key === "Enter" && enterTakes(row)))) onPick(row);
      else if (event.key === "Escape") onClose();
      else return false;
      event.preventDefault();
      return true;
    },
  }));

  const pointer = useRef<{ x: number; y: number } | null>(null);
  const markWhenPointerReallyMoved = (index: number) => (event: PointerEvent) => {
    const from = pointer.current;
    pointer.current = { x: event.clientX, y: event.clientY };
    const moved = from && (from.x !== event.clientX || from.y !== event.clientY);
    if (moved && !isMarked(rows[index]!, index)) mark(index);
  };

  if (!motion.shown) return null;
  const { size, heldSize, fold } = LOOKS[look];
  return (
    <div className="absolute bottom-full start-2 z-20 mb-2 max-w-[calc(100%-1rem)]">
      <div ref={list} role="listbox" aria-label={label} data-suggestions={look} data-open={motion.closing ? undefined : ""} data-ending-style={motion.closing ? "" : undefined} {...motion.exitProps}
        className={cn("tako-popup origin-bottom-left! max-w-full overflow-x-hidden", LIST, size, holdsRoom && heldSize)}>
        {title && <div className={HEADING}>{title}</div>}
        {rows.map((row, index) => (
          <Fragment key={row.id}>
            {row.heading && <div role="presentation" className={HEADING}>{row.heading}</div>}
            <Pressable
              role="option"
              aria-selected={isMarked(row, index)}
              data-highlighted={isMarked(row, index) ? "" : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(row)}
              onPointerMove={markWhenPointerReallyMoved(index)}
              className={popupRow(false)}
            >
              <span className="shrink-0">{row.icon(isMarked(row, index))}</span>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-body tracking-[0.01em] text-ink">{row.name}</span>
                  {row.tag && <span className="shrink-0 rounded-full bg-fill px-1.5 text-note font-medium text-ink-secondary">{row.tag}</span>}
                </span>
                {row.description && <span dir="auto" className={cn("text-small text-ink-tertiary", fold)}>{row.description}</span>}
              </span>
              {row.kind && <span className="shrink-0 text-end text-small text-ink-tertiary">{row.kind}</span>}
            </Pressable>
          </Fragment>
        ))}
      </div>
    </div>
  );
}
