import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Info, Maximize2, Minus, Plus, Shrink, X, type GlyphIcon } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { BOX_SURFACE, TILE_SURFACE } from "../frame/Shell";
import { cameraFitting, GROUP_WITHIN, grouped, leastZoom, MOST_ZOOM, onScreen, overlaps, type Camera, type Insets, type LatLon, type Point, type Rect, type Size } from "./geo";
import type { Ground } from "./ground";

export interface MapPin {
  id: string;
  position: LatLon;
  name: string;
  photo?: string;
  icon: GlyphIcon;
  badge?: string;
}

const CREDITS = [
  { words: "OpenFreeMap", url: "https://openfreemap.org" },
  { words: "© OpenMapTiles", url: "https://www.openmaptiles.org" },
  { words: "Data from OpenStreetMap", url: "https://www.openstreetmap.org/copyright" },
];

const PIN = 26;
const OPEN_PIN = { width: 58, height: 67, outline: "M29 67C27 61 22 57 16.5 55.2A29 29 0 1 1 41.5 55.2C36 57 31 61 29 67Z" };
const LABEL = { width: 122, line: 16, belowCentre: 18, belowTip: 5, fromEdge: 4, font: "600 13px" };
const HOVER_MS = { open: 80, close: 160 };
const EDGE = 12;
const CONTROL = 32;
const ZOOM_TOP = 52;
const PILL = cn("pointer-events-auto flex h-8 items-center rounded-full text-[14px] font-medium leading-5 text-ink", BOX_SURFACE);
const FOCUS_RING = "outline-offset-2 outline-accent focus-visible:outline-2 focus-visible:outline-solid";
const PRESSABLE = cn("cursor-pointer transition-colors duration-[120ms] hover:bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))]", FOCUS_RING);
const TOUCH_SIZED = "touch:after:absolute touch:after:-inset-1.5";
const TOUCH_SIZED_PIN = "touch:after:absolute touch:after:-inset-[9px]";

let pen: CanvasRenderingContext2D | null | undefined;

function widthOf(text: string): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return text.length * 7;
  pen.font = `${LABEL.font} ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(text).width;
}

function useWindowSize(on: boolean): Size | undefined {
  const [size, setSize] = useState<Size>();
  useLayoutEffect(() => {
    if (!on) return setSize(undefined);
    const read = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [on]);
  return size;
}

function useHovered(): [string | undefined, (id: string | undefined) => void] {
  const [hovered, setHovered] = useState<string>();
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(waiting.current), []);
  return [hovered, (id) => {
    clearTimeout(waiting.current);
    waiting.current = setTimeout(() => setHovered(id), id === undefined ? HOVER_MS.close : HOVER_MS.open);
  }];
}

interface Spot { pins: MapPin[]; at: Point; label?: { left: number; top: number; lines: number } }

function labelled(spots: Spot[], openId: string | undefined, taken: Rect[], mapWidth: number): Spot[] {
  const blocked = [...taken, ...spots.map(({ at }) => ({ left: at.x - PIN / 2, top: at.y - PIN / 2, width: PIN, height: PIN }))];
  return spots.map((spot, index) => {
    const pin = spot.pins[0]!;
    const open = pin.id === openId;
    if (spot.pins.length > 1 || (pin.badge !== undefined && !open) || spot.at.x < 0 || spot.at.x > mapWidth) return spot;
    const width = Math.min(LABEL.width, widthOf(pin.name));
    const lines = widthOf(pin.name) > LABEL.width ? 2 : 1;
    const tops = open && pin.badge === undefined ? [spot.at.y + LABEL.belowTip] : [spot.at.y + LABEL.belowCentre, spot.at.y - LABEL.belowCentre - lines * LABEL.line];
    const ownPin = blocked[taken.length + index];
    const left = Math.max(LABEL.fromEdge, Math.min(spot.at.x - width / 2, mapWidth - LABEL.fromEdge - width));
    const top = tops.find((one) => !blocked.some((rect) => rect !== ownPin && overlaps(rect, { left, top: one, width, height: lines * LABEL.line })));
    if (top === undefined) return spot;
    blocked.push({ left, top, width, height: lines * LABEL.line });
    return { ...spot, label: { left: left - spot.at.x, top: top - spot.at.y, lines } };
  });
}

function OpenPin({ pin: { photo, icon: Icon }, tint }: { pin: MapPin; tint: string }) {
  const clip = useId();
  const [failed, setFailed] = useState(false);
  return (
    <span style={{ width: OPEN_PIN.width, height: OPEN_PIN.height, left: -OPEN_PIN.width / 2, top: -OPEN_PIN.height }}
      className="absolute origin-bottom drop-shadow-[0_4px_8px_rgb(0_0_0/0.2)] transition-[scale,opacity] duration-300 ease-[cubic-bezier(0.2,1.4,0.4,1)] starting:scale-[0.45] starting:opacity-0 motion-reduce:transition-none">
      <svg width={OPEN_PIN.width} height={OPEN_PIN.height} viewBox={`0 0 ${OPEN_PIN.width} ${OPEN_PIN.height}`} aria-hidden="true" className="absolute inset-0">
        <clipPath id={clip}><path d={OPEN_PIN.outline} /></clipPath>
        <path d={OPEN_PIN.outline} fill={tint} />
        {photo && !failed && <image href={photo} width={OPEN_PIN.width} height={OPEN_PIN.height} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clip})`} onError={() => setFailed(true)} />}
      </svg>
      {(!photo || failed) && <Icon size={16} aria-hidden="true" className="absolute left-[21px] top-[21px] text-[#fcfcfc]" />}
    </span>
  );
}

export function CardMap({ inChatSize, pins, countLabel, tint, clear, activeId, onPick, children }: {
  inChatSize: Size;
  pins: MapPin[];
  countLabel: string;
  tint: string;
  clear: Insets;
  activeId?: string;
  onPick(id: string): void;
  children?: ReactNode;
}) {
  const [full, setFull] = useState(false);
  const size = useWindowSize(full) ?? inChatSize;
  const fit = useMemo(() => cameraFitting(pins.map(({ position }) => position), size, clear), [pins, size, clear]);
  const [moved, setMoved] = useState<Camera>();
  const camera = moved ?? fit;
  const [looking, fitted] = [onScreen(camera.centre, camera, size), onScreen(fit.centre, camera, size)];
  const hasMoved = Math.abs(camera.zoom - fit.zoom) > 0.01 || Math.hypot(looking.x - fitted.x, looking.y - fitted.y) > 1;
  const [hovered, hover] = useHovered();
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [dark, setDark] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const ground = useRef<Ground>(undefined);
  const start = useRef(fit);
  start.current = camera;

  useLayoutEffect(() => setDark(getComputedStyle(root.current!).getPropertyValue("--code-color-scheme").trim() !== "light"), []);

  useEffect(() => {
    let gone = false;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      seen.disconnect();
      const plain = (error: unknown) => {
        ground.current = undefined;
        console.warn("[cards] the map could not be drawn; its pins stay on a plain ground.", error);
      };
      void import("./ground")
        .then(({ mountGround }) => mountGround(host.current!, {
          scheme: dark ? "dark" : "light", camera: start.current, onMove: setMoved, onFail: plain,
          hints: { wheel: t("cards.map.zoomHint"), wheelOnMac: t("cards.map.zoomHintMac"), touch: t("cards.map.moveHint") },
        }))
        .then((mounted) => { if (gone) mounted.remove(); else ground.current = mounted; })
        .catch(plain);
    });
    seen.observe(root.current!);
    return () => {
      gone = true;
      seen.disconnect();
      ground.current?.remove();
      ground.current = undefined;
    };
  }, [dark, full]);

  useEffect(() => {
    if (!full) return;
    const leave = (event: KeyboardEvent) => { if (event.key === "Escape") setFull(false); };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [full]);

  const goTo = (next: Camera) => {
    const zoom = Math.min(MOST_ZOOM, Math.max(leastZoom(size.width), next.zoom));
    if (ground.current) ground.current.glideTo({ ...next, zoom });
    else setMoved({ ...next, zoom });
  };
  const openId = hovered ?? activeId;
  const lower = size.height - clear.bottom;
  const controls: Rect[] = [
    { left: 0, top: 0, width: size.width, height: EDGE + CONTROL + 4 },
    { left: size.width - EDGE - CONTROL - 4, top: ZOOM_TOP - 4, width: CONTROL + EDGE + 4, height: 2 * CONTROL + 8 },
    { left: 0, top: lower + 2 * EDGE, width: size.width, height: size.height },
  ];
  const spots = labelled(grouped(pins, ({ position }) => onScreen(position, camera, size), pins.some(({ badge }) => badge !== undefined) ? GROUP_WITHIN.prices : GROUP_WITHIN.pins), openId, controls, size.width)
    .filter(({ at }) => at.x > -OPEN_PIN.width && at.x < size.width + OPEN_PIN.width && at.y > -PIN && at.y < size.height + OPEN_PIN.height);
  const atLeast = camera.zoom <= leastZoom(size.width) + 0.01;
  const atMost = camera.zoom >= MOST_ZOOM - 0.01;
  const zoomButton = (Icon: GlyphIcon, name: string, by: number, stuck: boolean) => (
    <button type="button" aria-label={name} aria-disabled={stuck} onClick={() => { if (!stuck) goTo({ ...camera, zoom: camera.zoom + by }); }}
      className={cn("flex size-8 items-center justify-center", stuck ? "cursor-default text-ink/30" : PRESSABLE)}>
      <Icon size={16} aria-hidden="true" />
    </button>
  );

  const map = (
    <div ref={root} role="group" aria-label={countLabel} style={full ? undefined : size}
      className={cn("isolate overflow-hidden", full ? "fixed inset-0 z-[70] tracking-normal text-ink" : cn("relative rounded-[22px]", TILE_SURFACE), dark ? "bg-[#2a2a2a]" : "bg-[#f2f3f0]")}>
      <div ref={host} className="absolute inset-0" />
      <div className="pointer-events-none absolute inset-0">
        {spots.map(({ pins: here, at, label: name }) => {
          const [pin] = here;
          const open = here.length === 1 && pin!.id === openId;
          return (
            <div key={pin!.id} style={{ transform: `translate(${at.x}px, ${at.y}px)`, zIndex: open ? 1 : undefined }} className="absolute left-0 top-0">
              {here.length > 1 ? (
                <button type="button" aria-label={t("cards.map.group", { count: here.length })} onClick={() => atMost ? onPick(pin!.id) : goTo({ centre: pin!.position, zoom: camera.zoom + 1 })}
                  style={{ backgroundColor: tint, boxShadow: `0 0 0 4px color-mix(in srgb, ${tint} 30%, transparent)` }}
                  className="pointer-events-auto absolute -left-[15px] -top-[15px] flex h-[30px] min-w-[30px] cursor-pointer overflow-hidden rounded-full border-2 border-[#fcfcfc] text-[11px] font-semibold leading-4 text-[#fcfcfc] outline-offset-4 outline-accent hover:opacity-85 focus-visible:outline-2 focus-visible:outline-solid">
                  <span className="flex flex-1 items-center justify-center bg-[#00000052] px-1">{here.length}</span>
                </button>
              ) : (
                <button type="button" aria-label={pin!.name} onClick={() => onPick(pin!.id)} onPointerEnter={() => hover(pin!.id)} onPointerLeave={() => hover(undefined)}
                  style={pin!.badge === undefined ? { backgroundColor: tint } : open ? { backgroundColor: tint, color: "#fcfcfc" } : undefined}
                  className={cn("pointer-events-auto absolute flex cursor-pointer items-center justify-center rounded-full", FOCUS_RING, TOUCH_SIZED_PIN,
                    pin!.badge === undefined
                      ? "-left-[13px] -top-[13px] size-[26px] border-2 border-[#fcfcfc] shadow-[0_1px_6px_2px_rgb(0_0_0/0.16)]"
                      : cn("-top-[13px] h-[26px] -translate-x-1/2 whitespace-nowrap px-[9px] text-[11px] font-semibold leading-4 text-ink hover:opacity-85", BOX_SURFACE),
                    open && pin!.badge === undefined && "opacity-0")}>
                  {pin!.badge ?? <span className="size-2 rounded-full bg-[#fcfcfc]" />}
                </button>
              )}
              {open && pin!.badge === undefined && <OpenPin pin={pin!} tint={tint} />}
              {name && (
                <span aria-hidden="true" style={{ top: name.top, left: name.left, maxWidth: LABEL.width, WebkitLineClamp: name.lines }}
                  className={cn("absolute line-clamp-2 w-max text-center text-[13px] font-semibold leading-4 [paint-order:stroke_fill]", dark ? "text-[#fcfcfc] [-webkit-text-stroke:4px_#1c1c1c]" : "text-[#1c1c1c] [-webkit-text-stroke:4px_#fcfcfc]")}>
                  {pin!.name}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
        {hasMoved
          ? <button type="button" onClick={() => goTo(fit)} className={cn(PILL, PRESSABLE, "shrink-0 whitespace-nowrap px-3")}>{countLabel}</button>
          : <span className={cn(PILL, "shrink-0 whitespace-nowrap px-3")}>{countLabel}</span>}
        <div className="flex min-w-0 items-start gap-2">
          <div className="relative flex min-w-0 flex-col items-end gap-1">
            <span className={cn(PILL, "min-w-0 max-w-full gap-1 pe-1 ps-2.5 text-[12px] font-normal leading-4 text-ink-secondary")}>
              <span className="truncate">© OpenStreetMap</span>
              <button type="button" aria-expanded={creditsOpen} aria-label={t("cards.map.credits")} onClick={() => setCreditsOpen(!creditsOpen)} className={cn("relative flex size-6 shrink-0 items-center justify-center rounded-full", PRESSABLE, "touch:after:absolute touch:after:-inset-2.5")}>
                {creditsOpen ? <X size={14} aria-hidden="true" /> : <Info size={14} aria-hidden="true" />}
              </button>
            </span>
            {creditsOpen && (
              <span className={cn("pointer-events-auto flex flex-col items-start gap-1 rounded-[12px] px-3 py-2 text-[12px] leading-4 text-ink-secondary", BOX_SURFACE)}>
                {CREDITS.map(({ words, url }) => <button key={url} type="button" onClick={() => void openExternalLink(url)} className="cursor-pointer whitespace-nowrap rounded-[4px] underline-offset-2 outline-none hover:underline focus-visible:underline touch:py-1.5">{words}</button>)}
              </span>
            )}
          </div>
          <button type="button" aria-label={t(full ? "cards.map.leaveFullScreen" : "cards.map.fullScreen")} onClick={() => { setMoved(undefined); setFull(!full); }} className={cn(PILL, PRESSABLE, TOUCH_SIZED, "relative w-8 shrink-0 justify-center")}>
            {full ? <Shrink size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <div role="group" aria-label={t("cards.map.zoom")} style={{ top: ZOOM_TOP }} className={cn(PILL, "absolute end-3 h-auto flex-col overflow-hidden [&>button+button]:shadow-[0_-0.5px_0_color-mix(in_srgb,var(--color-ink)_12%,transparent)]")}>
        {zoomButton(Plus, t("cards.map.zoomIn"), 1, atMost)}
        {zoomButton(Minus, t("cards.map.zoomOut"), -1, atLeast)}
      </div>
      {children}
    </div>
  );
  return full ? <>{createPortal(map, document.body)}<div style={inChatSize} /></> : map;
}
