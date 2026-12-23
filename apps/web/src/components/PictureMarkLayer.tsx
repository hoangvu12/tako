import { useEffect, useRef, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { ArrowUp, Plus } from "../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { BADGE, BOX_FILL_ALPHA, LINE_ALPHA, LINE_WIDTH, NOTE_LIMIT, badgeCorner, inkScale, isNoted, linePath, type NotedMark } from "@/lib/picture-marks";
import type { Point, Size } from "@/mobile/viewers/image-gesture";
import type { View } from "./image-zoom";
import { CENTRED_LABEL } from "./PictureMarkActions";
import type { PictureMarks } from "./PictureMarking";

const CLICK_SLOP = 5;
const SMALLEST_BOX = 12;
const LINE_STEP = 1.5;
const NOTE_WIDTH = 320;
const EDGE = 8;
const BESIDE_PIN = 12;
const NOTE_GAP = 16;
const COMFORTABLE_ROOM = 160;
const BAR_ROOM = 64;

interface Placement {
  natural: Size;
  stage: Size;
  view: View;
  fit: number;
  picture: CSSProperties;
  transition: string;
  reduced: boolean;
}

const fraction = (value: number) => Math.max(0, Math.min(1, value));

function spotIn(element: Element, event: { clientX: number; clientY: number }): Point {
  const box = element.getBoundingClientRect();
  return { x: fraction((event.clientX - box.left) / box.width), y: fraction((event.clientY - box.top) / box.height) };
}

function between(from: Point, to: Point): Point & Size {
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
}

function Shapes({ marks, natural, scale, lineWidth, reduced }: { marks: PictureMarks; natural: Size; scale: number; lineWidth: number; reduced: boolean }) {
  const { open, stroke } = marks;
  const px = (size: number) => size / scale;
  const box = (mark: Point & Size) => ({ x: mark.x * natural.w, y: mark.y * natural.h, width: mark.w * natural.w, height: mark.h * natural.h });
  const line = (points: readonly Point[], colour: string) => ({ d: linePath(points, natural), fill: "none", stroke: colour, strokeOpacity: LINE_ALPHA, strokeWidth: lineWidth, strokeLinecap: "round", strokeLinejoin: "round" } as const);
  return (
    <>
      {marks.marks.map((mark) => {
        if (mark.kind === "line") return <path key={mark.id} {...line(mark.points, mark.colour)} />;
        if (mark.kind === "pin") return null;
        return mark === open
          ? <rect key={`${mark.id}:open`} {...box(mark)} fill="none" stroke={mark.colour} strokeWidth={px(2)} />
          : <rect key={mark.id} {...box(mark)} rx={px(2)} fill={mark.colour} fillOpacity={BOX_FILL_ALPHA} stroke={mark.colour} strokeWidth={px(1)} strokeDasharray={`${px(3)} ${px(2)}`}
              className={cn("opacity-70", !reduced && "transition-opacity duration-[120ms] ease-out starting:opacity-0")} />;
      })}
      {open?.kind === "box" && (
        <path fill="rgb(15 23 32 / 0.18)" fillRule="evenodd"
          d={`M0 0H${natural.w}V${natural.h}H0ZM${open.x * natural.w} ${open.y * natural.h}h${open.w * natural.w}v${open.h * natural.h}h${-open.w * natural.w}Z`} />
      )}
      {stroke?.kind === "box" && stroke.moved && <rect {...box(stroke)} fill="none" stroke={marks.colourOf("box")} strokeWidth={px(2)} strokeDasharray={`${px(6)} ${px(4)}`} />}
      {stroke?.kind === "line" && <path {...line(stroke.points, marks.colourOf("line"))} />}
    </>
  );
}

function useDrawing({ setStroke, latestStroke, place }: PictureMarks) {
  const start = useRef<{ id: number; at: Point; client: Point } | null>(null);
  const drop = () => {
    start.current = null;
    setStroke(null);
  };
  return {
    onPointerDown: (event: PointerEvent<SVGSVGElement>) => {
      if (event.button !== 0 || event.ctrlKey || start.current) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      const at = spotIn(event.currentTarget, event);
      start.current = { id: event.pointerId, at, client: { x: event.clientX, y: event.clientY } };
      setStroke(event.shiftKey || event.altKey ? { kind: "line", points: [at], moved: true } : { kind: "box", ...between(at, at), moved: false });
    },
    onPointerMove: (event: PointerEvent<SVGSVGElement>) => {
      const from = start.current, stroke = latestStroke();
      if (!stroke || from?.id !== event.pointerId) return;
      if (stroke.kind === "box") {
        const moved = stroke.moved || Math.hypot(event.clientX - from.client.x, event.clientY - from.client.y) > CLICK_SLOP;
        setStroke({ kind: "box", ...between(from.at, spotIn(event.currentTarget, event)), moved });
        return;
      }
      if (stroke.kind !== "line") return;
      const passed = event.nativeEvent.getCoalescedEvents();
      const added = (passed.length ? passed : [event.nativeEvent]).filter((one) => {
        if (Math.hypot(one.clientX - from.client.x, one.clientY - from.client.y) < LINE_STEP) return false;
        from.client = { x: one.clientX, y: one.clientY };
        return true;
      }).map((one) => spotIn(event.currentTarget, one));
      if (added.length) setStroke({ ...stroke, points: [...stroke.points, ...added] });
    },
    onPointerUp: (event: PointerEvent<SVGSVGElement>) => {
      const from = start.current;
      if (from?.id !== event.pointerId) return;
      const drawn = latestStroke();
      drop();
      if (!drawn) return;
      if (drawn.kind === "line") place({ kind: "line", points: drawn.points });
      else if (!drawn.moved) place({ kind: "pin", ...from.at });
      else if (drawn.kind === "box") {
        const shown = event.currentTarget.getBoundingClientRect();
        if (drawn.w * shown.width >= SMALLEST_BOX && drawn.h * shown.height >= SMALLEST_BOX) place({ kind: "box", x: drawn.x, y: drawn.y, w: drawn.w, h: drawn.h });
      }
    },
    onPointerCancel: drop,
  };
}

function notePlace(mark: NotedMark, picture: Size, origin: Point, stage: Size): CSSProperties {
  const width = Math.min(NOTE_WIDTH, stage.w - EDGE * 2);
  const within = (value: number, most: number) => Math.max(EDGE, Math.min(value, most));
  const anchor = origin.x + (mark.kind === "box" ? mark.x + mark.w : mark.x) * picture.w;
  const left = within(mark.kind === "box" ? anchor - width : anchor + BESIDE_PIN, stage.w - EDGE - width);
  const top = origin.y + mark.y * picture.h;
  const bottom = mark.kind === "box" ? top + mark.h * picture.h : top;
  const roomBelow = stage.h - BAR_ROOM - NOTE_GAP - bottom;
  const roomAbove = top - BADGE - NOTE_GAP - BAR_ROOM;
  const below = roomBelow >= COMFORTABLE_ROOM || roomBelow > roomAbove;
  const lowest = Math.max(BAR_ROOM, stage.h - BAR_ROOM - COMFORTABLE_ROOM);
  return {
    left, width,
    transformOrigin: `${Math.max(0, Math.min(anchor - left, width))}px ${below ? "0%" : "100%"}`,
    ...(below ? { top: Math.max(BAR_ROOM, Math.min(bottom + NOTE_GAP, lowest)) } : { bottom: Math.max(BAR_ROOM, Math.min(stage.h - top + BADGE + NOTE_GAP, lowest)) }),
  };
}

function NoteBox({ mark, marks, style, reduced }: { mark: NotedMark; marks: PictureMarks; style: CSSProperties; reduced: boolean }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const input = field.current!;
    const dialog = input.closest<HTMLElement>("[role=dialog]");
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    return () => dialog?.focus({ preventScroll: true });
  }, []);
  const submit = t(!marks.batch ? "attach.markUp.sendNote" : marks.editing ? "attach.markUp.saveNote" : "attach.markUp.addNote");
  return (
    <div
      data-picture-note=""
      style={{ ...style, "--mark": mark.colour } as CSSProperties}
      className={cn(
        "absolute z-[3] rounded-[14px] bg-composer/[0.92] p-px inset-ring inset-ring-ink/[0.12] text-ink backdrop-blur-[16px] backdrop-saturate-[1.2]",
        "shadow-[0_0_0_1px_color-mix(in_srgb,var(--mark)_40%,transparent),0_8px_24px_-6px_rgb(0_0_0/0.1)] [:root[data-scheme=dark]_&]:shadow-[0_0_0_1px_color-mix(in_srgb,var(--mark)_40%,transparent),0_8px_24px_-6px_rgb(0_0_0/0.4)]",
        "transition-[opacity,scale] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0",
        !reduced && "starting:scale-[0.94]",
      )}
    >
      <textarea
        ref={field}
        data-viewer-scrolls=""
        dir="auto"
        rows={1}
        maxLength={NOTE_LIMIT}
        value={mark.note}
        onChange={(event) => marks.write(event.target.value)}
        placeholder={t("attach.markUp.note")}
        aria-label={t("attach.markUp.note")}
        className="block max-h-32 w-full resize-none overflow-y-auto bg-transparent px-3 py-2 text-[14px] leading-[22.4px] outline-none [field-sizing:content] [scrollbar-width:thin] placeholder:text-ink-tertiary"
      />
      {mark.note && (
        <div className="-mt-0.5 flex items-center justify-between gap-2 pb-2 ps-3 pe-2">
          <button type="button" role="switch" aria-checked={marks.batch} onMouseDown={(event) => event.preventDefault()} onClick={() => marks.setBatch(!marks.batch)}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-full text-[13px] leading-[18px] text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
            <span className={CENTRED_LABEL}>{t("attach.markUp.batch")}</span>
            <span aria-hidden="true" className={cn("relative h-4 w-[26px] rounded-full transition-[background-color] duration-[120ms] ease-[ease]", marks.batch ? "bg-accent-border" : "bg-ink/[0.12]")}>
              <span className={cn("absolute left-0.5 top-0.5 size-3 rounded-full bg-white shadow-[0_2px_2px_rgb(20_20_20/0.07)]", !reduced && "transition-[translate] duration-[120ms] ease-[ease]", marks.batch && "translate-x-2.5")} />
            </span>
          </button>
          <button type="button" onClick={marks.submitNote} aria-label={submit} title={submit}
            className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink text-app transition-colors duration-[120ms] ease-out hover:bg-ink/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
            {marks.batch ? <Plus size={12} /> : <ArrowUp size={12} />}
          </button>
        </div>
      )}
    </div>
  );
}

export function PictureMarkLayer({ marks, placement, onContextMenu }: { marks: PictureMarks; placement: Placement; onContextMenu: (event: MouseEvent) => void }) {
  const { natural, stage, view, fit, transition, reduced } = placement;
  const pointer = useDrawing(marks);
  const shown = { w: natural.w * view.scale, h: natural.h * view.scale };
  const origin = { x: (stage.w - shown.w) / 2 + view.centreOffset.x, y: (stage.h - shown.h) / 2 + view.centreOffset.y };
  const ink = inkScale({ w: natural.w * fit, h: natural.h * fit });
  let number = 0;
  return (
    <>
      <svg
        aria-hidden="true"
        data-picture-marks={marks.drawing ? "drawing" : ""}
        style={placement.picture}
        className={cn("absolute left-1/2 top-1/2 overflow-hidden", !marks.drawing ? "pointer-events-none" : marks.full ? "cursor-not-allowed touch-none" : "cursor-crosshair touch-none")}
        onContextMenu={onContextMenu}
        onMouseDown={(event) => event.preventDefault()}
        {...pointer}
      >
        <Shapes marks={marks} natural={natural} scale={view.scale} lineWidth={(LINE_WIDTH * ink) / fit} reduced={reduced} />
      </svg>
      {marks.open && <div data-picture-note-dismiss="" className="absolute inset-0 z-[1]" onMouseDown={(event) => { event.preventDefault(); marks.closeNote(); }} />}
      {marks.marks.filter(isNoted).map((mark) => {
        const corner = badgeCorner(mark, shown, BADGE);
        number += 1;
        return (
          <button
            key={mark.id}
            type="button"
            title={mark.note}
            aria-label={t("attach.markUp.edit", { number, note: mark.note })}
            disabled={marks.sending}
            onClick={() => marks.openNote(mark)}
            style={{ transform: `translate(${origin.x + corner.x}px, ${origin.y + corner.y}px)`, transition, backgroundColor: mark.colour }}
            className="group/badge absolute left-0 top-0 z-[2] flex size-[22px] select-none items-center justify-center rounded-[11px_11px_11px_2px] text-[12px] font-semibold tabular-nums text-white shadow-[0_0_0_2px_#fff,0_1px_2px_rgb(0_0_0/0.22)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
          >
            <span className={cn(CENTRED_LABEL, "group-active/badge:scale-95", !reduced && "transition-[scale] duration-[120ms] ease-out")}>{number}</span>
          </button>
        );
      })}
      {marks.open && <NoteBox key={marks.open.id} mark={marks.open} marks={marks} style={notePlace(marks.open, shown, origin, stage)} reduced={reduced} />}
    </>
  );
}
