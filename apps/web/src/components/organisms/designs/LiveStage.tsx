import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { cn } from "@/lib/cn";
import type { DesignCardPayload } from "../../../../../../packages/shared/design/card";
import type { Design } from "../../../../../../packages/shared/design/design";
import { useMotionReduced } from "@/components/molecules/SheetMotion";
import { cameraOn, follow, isGliding, showsAll, viewAt, type Camera } from "./camera";
import { around, type Size } from "./canvas-view";
import { useNow, usePlayedDesign } from "./use-played-design";
import { useRenderer } from "./use-renderer";
import { nextWord, wantedWord, type HeldWord, type Word } from "./word";
import { WorkerCursors } from "./WorkerCursors";

const LOOKS_EVERY_MS = 120;
const FADE_MS = 200;
const PICTURE_SETTLES_MS = 1500;

export interface LiveStageProps {
  card: DesignCardPayload;
  playsBlocksSince: number | null;
  shownSince: number;
  hasPicture: boolean;
  mustLeave: boolean;
  onCovers(covers: boolean): void;
  onWord(word: Word | null): void;
  onOver(): void;
  onLeft(): void;
}

function onlyScreensOf(design: Design, card: DesignCardPayload): Design {
  const named = new Set(card.screens.map(({ id }) => id));
  return { ...design, screens: design.screens.filter((id) => named.has(id)) };
}

function useSize(ref: RefObject<HTMLElement | null>): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setSize(width && height ? { width, height } : null);
    });
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, [ref]);
  return size;
}

export function LiveStage({ card, playsBlocksSince, shownSince, hasPicture, mustLeave, onCovers, onWord, onOver, onLeft }: LiveStageProps) {
  const reduced = useMotionReduced();
  const drawing = useRef<HTMLSpanElement>(null);
  const { renderer, boxesRead, failed } = useRenderer(drawing);
  const live = usePlayedDesign(card.botId, card.designId, card.revision);
  const { play, problem, playsNow, playSince, isChecking } = live;
  const size = useSize(drawing);
  const [camera, setCamera] = useState<Camera | null>(null);
  const [glides, setGlides] = useState(false);
  const now = Math.max(live.now, useNow(glides ? "frame" : LOOKS_EVERY_MS));

  const [hasStarted, setStarted] = useState(false);
  const isReady = renderer !== null && play !== null;
  useLayoutEffect(() => {
    if (!isReady || hasStarted) return;
    if (playsBlocksSince !== null) playSince(playsBlocksSince);
    setStarted(true);
  }, [isReady, hasStarted, playsBlocksSince, playSince]);

  const design = useMemo(() => (hasStarted && live.design ? onlyScreensOf(live.design, card) : null), [hasStarted, live.design, card]);
  const boxes = useMemo(() => (renderer && design ? new Map(renderer.screens(design)) : null), [renderer, design, boxesRead]);
  const isOver = card.state !== "working";
  useLayoutEffect(() => {
    if (!boxes?.size || !size) return;
    const scene = { parts: play!.parts, boxes, isOver, stage: size };
    setCamera((held) => (held ? follow(held, scene, now) : cameraOn(around(boxes.values()), now)));
  }, [boxes, size, play, isOver, now]);
  const isMoving = camera !== null && !reduced && isGliding(camera, now);
  if (glides !== isMoving) setGlides(isMoving);

  const viewedAt = isMoving ? now : Infinity;
  const view = useMemo(() => camera && size && viewAt(camera, size, viewedAt), [camera, size, viewedAt]);
  useLayoutEffect(() => {
    if (renderer && design?.screens.length && view) renderer.draw(design, view);
  }, [renderer, design, view]);

  const [held, setHeld] = useState<HeldWord>({ word: { says: "working" }, since: shownSince });
  const { parts } = play ?? { parts: [] };
  useEffect(() => {
    if (hasStarted) setHeld((word) => nextWord(word, wantedWord({ parts, isChecking, state: card.state }, now), now));
  }, [hasStarted, parts, isChecking, card.state, now]);
  useEffect(() => { if (hasStarted) onWord(held.word); }, [hasStarted, held, onWord]);
  useEffect(() => () => onWord(null), [onWord]);

  const [settledAt, setSettledAt] = useState(Infinity);
  const file = card.picture?.file;
  useEffect(() => { setSettledAt(isOver && hasPicture ? performance.now() + PICTURE_SETTLES_MS : Infinity); }, [isOver, hasPicture, file]);
  const [hasCovered, setHasCovered] = useState(false);
  const isAtRest = !playsNow && !isMoving && camera !== null && boxes !== null && showsAll(camera, boxes) && held.word.says === card.state;
  const isFinished = isOver && (!hasCovered || (isAtRest && now >= settledAt));
  const isDone = isFinished || failed || problem === "gone";
  const covers = view !== null && !isDone && !mustLeave;
  if (covers && !hasCovered) setHasCovered(true);
  useEffect(() => {
    onCovers(covers);
    return () => onCovers(false);
  }, [covers, onCovers]);
  useEffect(() => {
    if (!isDone && !mustLeave) return;
    const gone = setTimeout(isDone ? onOver : onLeft, reduced ? 0 : FADE_MS);
    return () => clearTimeout(gone);
  }, [isDone, mustLeave, reduced, onOver, onLeft]);

  return (
    <span data-live-stage={covers ? "shown" : "hidden"} className={cn("absolute inset-0 overflow-hidden bg-canvas", !reduced && "transition-opacity duration-base ease-out", !covers && "opacity-0")}>
      <span ref={drawing} className="block size-full" />
      {renderer && view && <WorkerCursors live={live} now={now} view={view} renderer={renderer} />}
    </span>
  );
}
