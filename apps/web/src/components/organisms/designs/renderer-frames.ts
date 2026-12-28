import type { CanvasKit, Image, Surface } from "canvaskit-wasm";
import type { Design } from "../../../../../../packages/shared/design/design";
import type { Texts } from "../../../../../../packages/shared/design-drawing/text";
import type { DesignRenderer, DesignView, RendererOptions } from "./renderer";
import type { PixelWidth } from "./renderer-files";
import type { PlaceNodes } from "./renderer-layouts";
import { areaShown, touch, type PixelSize, type Place } from "./renderer-place";
import { createScreens } from "./renderer-screens";
import { openGraphics } from "./renderer-surface";
import { mostBytesToCover, createTiles } from "./renderer-tiles";

const MOVING_MS = 4;
const STILL_MS = 8;
const SETTLE_MS = 100;
/** Skia places a letter up to a quarter of a pixel elsewhere on a tile, so the view is drawn once without tiles when all is quiet. */
const REST_MS = 400;
const MOST_ZOOM_STRETCH_LOG2 = 0.25;

const SMALL_PICTURE_PIXELS = 16_384;
/** A small picture is kept twice: as it was drawn, and with the smaller sizes Skia makes of it. */
const SMALL_PICTURE_BYTES_PER_PIXEL = 4 + 4 * (4 / 3);

export interface Tuning {
  tiled(size: PixelSize): boolean;
  mostGraphicsBytes(size: PixelSize): number;
}

const COVERS = { tiles: 3, smallPictures: 3, rest: 2 };
const ALL_COVERS = COVERS.tiles + COVERS.smallPictures + COVERS.rest;

export const TUNING: Tuning = {
  tiled: ({ width, height }) => width * height > 1024 * 1024,
  mostGraphicsBytes: (size) => ALL_COVERS * mostBytesToCover(size),
};

function watchPixels(canvas: HTMLCanvasElement, onChange: (size: PixelSize) => void): () => void {
  const observer = new ResizeObserver(([entry]) => {
    const exact = entry!.devicePixelContentBoxSize?.[0];
    onChange(exact ? { width: exact.inlineSize, height: exact.blockSize } : pixelsOf(canvas));
  });
  try {
    observer.observe(canvas, { box: "device-pixel-content-box" });
  } catch {
    // Safari 26 can't watch that box.
    observer.observe(canvas);
  }
  return () => observer.disconnect();
}

const pixelsOf = (canvas: HTMLCanvasElement): PixelSize =>
  ({ width: Math.round(canvas.clientWidth * devicePixelRatio), height: Math.round(canvas.clientHeight * devicePixelRatio) });

const powerOfTwoBelow = (value: number): number => 2 ** Math.floor(Math.log2(value));

interface Frame { design: Design; view: DesignView }

export interface Frames extends Omit<DesignRenderer, "parts"> {
  drawAgainWith(files: ReadonlySet<string>): void;
}

export interface FrameNeeds extends RendererOptions {
  placeNodes: PlaceNodes;
  imageOf(file: string, pixelWidth: number): Image | undefined;
  onImages(botId: string, pixelWidths: ReadonlyMap<string, PixelWidth>, isMoving: boolean): void;
}

export function openFrames(CK: CanvasKit, texts: Texts, canvas: HTMLCanvasElement, tuning: Tuning, { onImages, onScreenBoxesChanged, ...drawing }: FrameNeeds): Frames {
  const shown = canvas.getContext("bitmaprenderer")!;
  const screens = createScreens(CK, texts, drawing);
  const tiles = createTiles(CK, screens.pictureOf);
  let graphics = openGraphics(CK, replaceGraphics);
  let size = pixelsOf(canvas);
  let frame: Frame | undefined;
  let isAsked = false;
  let was = { isZooming: false, showsTiles: false };
  let drawnAt = 0, movedAt = -Infinity, zoomedAt = -Infinity, busyAt = 0;
  let next = 0;

  function forgetGraphics(): void {
    tiles.forgetAll();
    screens.forgetSmallPictures();
  }

  function replaceGraphics(): void {
    forgetGraphics();
    graphics.close();
    graphics = openGraphics(CK, replaceGraphics);
    isAsked = true;
    paint();
  }

  function work(surface: Surface, { design, view }: Frame): { isNew: boolean; isDone: boolean } {
    const now = performance.now();
    const isMoving = now - movedAt < SETTLE_MS, isZooming = now - zoomedAt < SETTLE_MS;
    const scale = view.zoom * devicePixelRatio;
    const [x, y] = [-view.x * scale, -view.y * scale].map(isZooming ? Number : Math.round) as [number, number];
    const place: Place = { x, y, scale }, area = areaShown(place, size);
    const isAccelerated = surface.reportBackendTypeIsGPU();
    const share = tuning.mostGraphicsBytes(size) / ALL_COVERS;
    const smallPixels = !isAccelerated ? 0 : Math.min(SMALL_PICTURE_PIXELS, powerOfTwoBelow((share * COVERS.smallPictures) / SMALL_PICTURE_BYTES_PER_PIXEL / design.screens.length));
    const deadline = now + (isMoving ? MOVING_MS : STILL_MS);
    let steps = 0;
    const haveTime = (): boolean => !steps++ || performance.now() < deadline;

    const isTiled = isAccelerated && tuning.tiled(size);
    const { cells, area: needed } = isTiled ? tiles.cover(place, size, isZooming ? 2 ** Math.ceil(Math.log2(scale) - MOST_ZOOM_STRETCH_LOG2) : scale) : { cells: [], area };
    while (!screens.areDone(smallPixels, needed) && haveTime()) screens.drawNext(surface, smallPixels, needed);
    while (!isMoving && !screens.haveRightImages(scale, area) && haveTime()) screens.drawNextWithRightImages(scale, area);
    const changed = screens.takeChangedAreas();
    const replaced = tiles.forgetUnder(changed);
    for (const cell of cells) {
      if (tiles.has(cell)) continue;
      if (replaced.some((box) => touch(box, cell.area)) || (screens.areDone(smallPixels, cell.area) && haveTime())) tiles.draw(surface, cell);
    }
    tiles.keepLastShown(share * COVERS.tiles);

    const isComplete = !isMoving && screens.areDone(smallPixels, needed) && screens.haveRightImages(scale, area) && cells.every(tiles.has);
    const hasChanged = steps > 0 || changed.some((box) => touch(box, area));
    if (isMoving || hasChanged) busyAt = now;
    const showsTiles = isTiled && !(isComplete && now - busyAt >= REST_MS);
    const isNew = isAsked || hasChanged || isZooming !== was.isZooming || showsTiles !== was.showsTiles;
    if (isNew) {
      const target = surface.getCanvas();
      target.clear(CK.TRANSPARENT);
      if (!showsTiles) screens.show(surface, place, size);
      else {
        if (!cells.every(tiles.has)) screens.showRoughly(target, place, size);
        tiles.show(target, place, cells);
      }
    }
    was = { isZooming, showsTiles };
    onImages(design.botId, screens.imagePixelWidthsAt(scale, area), isMoving);
    while (isComplete && !screens.areDone(smallPixels) && haveTime()) screens.drawNext(surface, smallPixels);
    return { isNew, isDone: isComplete && !showsTiles && screens.areDone(smallPixels) };
  }

  function paint(): void {
    cancelAnimationFrame(next);
    if (!frame || !size.width || !size.height) return;
    const now = frame;
    screens.use(now.design, now.view.zoom * devicePixelRatio);
    let progress = { isNew: false, isDone: true };
    const bytesForSkia = tuning.mostGraphicsBytes(size) - tiles.bytes() - screens.smallPictureBytes();
    const image = graphics.paint(size, bytesForSkia, (surface) => (progress = work(surface, now)).isNew);
    if (image) {
      isAsked = false;
      if (canvas.width !== size.width || canvas.height !== size.height) Object.assign(canvas, size);
      shown.transferFromImageBitmap(image);
    }
    if (!progress.isDone) next = requestAnimationFrame(goOn);
    if (screens.takeBoxesChanged()) onScreenBoxesChanged?.();
  }

  function goOn(frameStart: number): void {
    if (drawnAt >= frameStart) next = requestAnimationFrame(goOn);
    else paint();
  }

  const stopWatching = watchPixels(canvas, (now) => {
    if (now.width === size.width && now.height === size.height) return;
    size = now;
    movedAt = performance.now();
    isAsked = true;
    paint();
  });

  return {
    screens(design) {
      screens.use(design);
      return screens.boxes();
    },
    draw(design, view) {
      const now = performance.now(), before = frame?.view;
      if (before && design === frame!.design && view.x === before.x && view.y === before.y && view.zoom === before.zoom) return;
      if (before && view.zoom !== before.zoom) zoomedAt = movedAt = now;
      else if (before && (view.x !== before.x || view.y !== before.y)) movedAt = now;
      frame = { design, view };
      drawnAt = now;
      isAsked = true;
      paint();
    },
    drawAgainWith(files) {
      screens.drawAgainWith(files);
      paint();
    },
    close() {
      cancelAnimationFrame(next);
      stopWatching();
      tiles.close();
      screens.close();
      graphics.close();
      shown.transferFromImageBitmap(null);
    },
  };
}
