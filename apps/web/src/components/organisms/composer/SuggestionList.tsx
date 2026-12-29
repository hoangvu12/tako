import { Fragment, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from "react";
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
  isLate?: boolean;
}

export interface SuggestionKeys {
  takesKey(event: KeyboardEvent): boolean;
  noteTyped(): void;
}

const LOOKS = {
  commands: { width: "w-80", rowsHeight: "max-h-80", fold: "line-clamp-2 break-words" },
  mentions: { width: "w-72", rowsHeight: "max-h-72", fold: "block truncate" },
} as const;

const always = () => true;
const nothing = () => {};

export function SuggestionList<Row extends SuggestionRow>({ keys, look, label, title, trigger, rows, isWaiting = false, isNarrowed = false, onPick, onClose, onMoved = nothing, onTyped, enterTakes = always }: {
  keys: Ref<SuggestionKeys>;
  look: keyof typeof LOOKS;
  label: string;
  title?: string;
  trigger: string | null;
  rows: readonly Row[];
  isWaiting?: boolean;
  isNarrowed?: boolean;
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
  const [marked, setMarked] = useState<{ shownFor: string | null; id?: string; byPerson: boolean }>({ shownFor, byPerson: false });
  if (marked.shownFor !== shownFor) setMarked({ shownFor, byPerson: false });
  const lateCount = Math.max(0, rows.findIndex((row) => !row.isLate));
  const markedAt = marked.shownFor === shownFor ? rows.findIndex((row) => row.id === marked.id) : -1;
  const highlight = markedAt < 0 ? lateCount : markedAt;
  const isMarked = (row: Row, index: number) => index === highlight && (!row.isRetry || marked.byPerson);
  const mark = (index: number) => { onMoved(); setMarked({ shownFor, id: rows[index]!.id, byPerson: true }); };
  const list = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fromTheEnd = useRef(0), placedLate = useRef(0);
  const rememberScroll = () => { const box = scroller.current; if (box) fromTheEnd.current = box.scrollHeight - box.scrollTop; };
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && lateCount > placedLate.current) box.scrollTop = box.scrollHeight - fromTheEnd.current;
    placedLate.current = lateCount;
    rememberScroll();
  });
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [rows[highlight]?.id, open, trigger]);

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
  const { width, rowsHeight, fold } = LOOKS[look];
  const retryAt = rows.findIndex((row) => row.isRetry && !row.isLate);
  const drawRow = (row: Row, index: number) => (
    <Fragment key={row.id}>
      {row.heading && row.heading !== rows[index - 1]?.heading && <div role="presentation" className={HEADING}>{row.heading}</div>}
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
  );
  return (
    <div className="absolute bottom-full start-2 z-20 mb-2 max-w-[calc(100%-1rem)]">
      <div ref={list} role="listbox" aria-label={label} data-suggestions={look} data-open={motion.closing ? undefined : ""} data-ending-style={motion.closing ? "" : undefined} {...motion.exitProps}
        className={cn("tako-popup flex max-w-full origin-bottom-left! flex-col overflow-hidden", width, holdsRoom && "min-h-80")}>
        <div ref={scroller} onScroll={rememberScroll} role="presentation" className={cn(LIST, "scroll-py-1.5 overflow-x-hidden", rowsHeight, retryAt >= 0 && "pb-0 empty:pt-1")}>
          {title && <div className={HEADING}>{title}</div>}
          {rows.map((row, index) => index !== retryAt && drawRow(row, index))}
        </div>
        {retryAt >= 0 && <div role="presentation" className="flex shrink-0 flex-col px-1.5 pb-1.5 pt-0.5">{drawRow(rows[retryAt]!, retryAt)}</div>}
      </div>
    </div>
  );
}
