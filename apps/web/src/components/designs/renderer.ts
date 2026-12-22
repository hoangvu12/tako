import type { Canvas, CanvasKit, Surface } from "canvaskit-wasm";
import canvaskitWasm from "canvaskit-wasm/bin/canvaskit.wasm?url";
import type { Design } from "../../../../../packages/shared/design/design";
import { designFilePath } from "../../../../../packages/shared/design/routes";
import { INTER, isBundled } from "../../../../../packages/shared/design-drawing/fonts";
import type { createScreens } from "../../../../../packages/shared/design-drawing/screens";
import type { Texts } from "../../../../../packages/shared/design-drawing/text";
import { drawnAsFilesArrive } from "./renderer-files";

export interface DesignView { x: number; y: number; zoom: number }

export interface DesignBox { x: number; y: number; w: number; h: number }

/** A Design is never changed in place: a changed one comes as another object. */
export interface DesignRenderer {
  /** Brings the images and fonts of a Design. Drawing does it too, but until they are here, a text may be laid out in another font. */
  load(design: Design): Promise<void>;
  /** Where each Screen is on the Canvas, after layout. */
  screens(design: Design): Map<string, DesignBox>;
  /** `view` is the Canvas point at the top left corner, and CSS pixels per Canvas pixel. */
  draw(design: Design, view: DesignView): void;
  close(): void;
}

const NODE_MODULES = "../../../../../node_modules/";
const FONT_URLS = import.meta.glob<string>([
  "../../../../../node_modules/inter-ui/variable/{InterVariable,InterVariable-Italic}.woff2",
  "../../../../../node_modules/@fontsource-variable/{geist,geist-mono}/files/*-wght-{normal,italic}.woff2",
  "../../../../../node_modules/twemoji-colr-font/twemoji.woff2",
  "../../../../../node_modules/@fontsource/noto-sans-math/files/noto-sans-math-latin-400-normal.woff2",
  "../../../../../node_modules/@fontsource/noto-sans-symbols-2/files/noto-sans-symbols-2-symbols-400-normal.woff2",
  "../../../../../node_modules/@fontsource-variable/noto-sans-symbols/files/noto-sans-symbols-symbols-wght-normal.woff2",
], { eager: true, query: "?url", import: "default", exhaustive: true });

interface Engine { CK: CanvasKit; texts: Texts; createScreens: typeof createScreens }

async function bytesOf(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

const readFile = (botId: string, file: string) => bytesOf(isBundled(file) ? FONT_URLS[NODE_MODULES + file]! : designFilePath(botId, file));

async function loadEngine(): Promise<Engine> {
  const [CK, { createTexts }, { createFiles }, { createScreens }, inter] = await Promise.all([
    import("canvaskit-wasm").then(({ default: start }) => start({ locateFile: () => canvaskitWasm })),
    import("../../../../../packages/shared/design-drawing/text"),
    import("../../../../../packages/shared/design-drawing/files"),
    import("../../../../../packages/shared/design-drawing/screens"),
    bytesOf(FONT_URLS[NODE_MODULES + INTER]!),
    import("taffy-layout/wasm").then(({ default: start }) => start()),
  ]);
  const files = createFiles(CK);
  files.add(INTER, inter);
  return { CK, texts: createTexts(CK, files), createScreens };
}

let engine: Promise<Engine> | undefined;
let users = 0;

function borrowEngine(): Promise<Engine> {
  users += 1;
  engine ??= loadEngine();
  return engine;
}

function returnEngine(): void {
  users -= 1;
  if (users) return;
  engine?.then(({ texts }) => texts.close(), () => undefined);
  engine = undefined;
}

interface PixelSize { width: number; height: number }

const GRAPHICS_CACHE_BYTES_PER_RENDERER = 256 * 1024 * 1024;

interface BackBuffer {
  paint(size: PixelSize, draw: (canvas: Canvas) => void): ImageBitmap | null;
  close(): void;
}

function openBackBuffer(page: OffscreenCanvas, surfaceOf: (size: PixelSize) => Surface | null, isLost: () => boolean, close: () => void): BackBuffer {
  let surface: Surface | null = null;
  return {
    paint(size, draw) {
      if (isLost()) return null;
      if (!surface || page.width !== size.width || page.height !== size.height) {
        surface?.dispose();
        Object.assign(page, size);
        surface = surfaceOf(size);
      }
      if (!surface) return null;
      draw(surface.getCanvas());
      surface.flush();
      return page.transferToImageBitmap();
    },
    close() {
      surface?.dispose();
      close();
    },
  };
}

function webglBackBuffer(CK: CanvasKit, onLost: () => void): BackBuffer | null {
  const page = new OffscreenCanvas(1, 1);
  const handle = CK.GetWebGLContext(page);
  const context = handle ? CK.MakeWebGLContext(handle) : null;
  if (!context) return null;
  context.setResourceCacheLimitBytes(GRAPHICS_CACHE_BYTES_PER_RENDERER);
  const graphics = page.getContext("webgl2")!;
  page.addEventListener("webglcontextlost", onLost);
  return openBackBuffer(page, ({ width, height }) => CK.MakeOnScreenGLSurface(context, width, height, CK.ColorSpace.SRGB), () => graphics.isContextLost(), () => {
    page.removeEventListener("webglcontextlost", onLost);
    context.releaseResourcesAndAbandonContext();
    context.delete();
    CK.deleteContext(handle);
    graphics.getExtension("WEBGL_lose_context")?.loseContext();
  });
}

function softwareBackBuffer(CK: CanvasKit): BackBuffer {
  const page = new OffscreenCanvas(1, 1);
  return openBackBuffer(page, () => CK.MakeSWCanvasSurface(page), () => false, () => undefined);
}

const snapToPixel = Math.round;

const pixelsOf = (canvas: HTMLCanvasElement): PixelSize =>
  ({ width: Math.round(canvas.clientWidth * devicePixelRatio), height: Math.round(canvas.clientHeight * devicePixelRatio) });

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

export async function openRenderer(canvas: HTMLCanvasElement): Promise<DesignRenderer> {
  const { CK, texts, createScreens } = await borrowEngine().catch((error: unknown) => {
    returnEngine();
    throw error;
  });
  const shown = canvas.getContext("bitmaprenderer")!;
  const screens = createScreens(CK, texts);
  const newBackBuffer = () => webglBackBuffer(CK, replaceBackBuffer) ?? softwareBackBuffer(CK);
  let backBuffer = newBackBuffer();
  let size = pixelsOf(canvas);
  let frame: { design: Design; view: DesignView } | undefined;

  function replaceBackBuffer(): void {
    backBuffer.close();
    backBuffer = newBackBuffer();
    paint();
  }

  function drawPart(target: Canvas, design: Design, { x, y }: { x: number; y: number }, { width, height }: PixelSize, scale: number): void {
    const right = x + width / scale, bottom = y + height / scale;
    target.clear(CK.TRANSPARENT);
    target.save();
    target.translate(snapToPixel(-x * scale), snapToPixel(-y * scale));
    target.scale(scale, scale);
    for (const { boxOnCanvas: box, drawing } of screens.of(design).values()) {
      if (box.x >= right || box.y >= bottom || box.x + box.w <= x || box.y + box.h <= y) continue;
      target.save();
      target.translate(box.x, box.y);
      target.drawPicture(drawing);
      target.restore();
    }
    target.restore();
  }

  function paint(): void {
    if (!frame || !size.width || !size.height) return;
    const { design, view } = frame;
    const image = backBuffer.paint(size, (target) => drawPart(target, design, view, size, view.zoom * devicePixelRatio));
    if (!image) return;
    Object.assign(canvas, size);
    shown.transferFromImageBitmap(image);
  }

  const stopWatching = watchPixels(canvas, (next) => {
    if (next.width === size.width && next.height === size.height) return;
    size = next;
    paint();
  });

  return drawnAsFilesArrive({
    screens: (design) => new Map([...screens.of(design)].map(([id, { boxOnCanvas }]) => [id, boxOnCanvas])),
    draw(design, view) {
      frame = { design, view };
      paint();
    },
    close() {
      stopWatching();
      backBuffer.close();
      screens.close();
      shown.transferFromImageBitmap(null);
      returnEngine();
    },
  }, texts.files, readFile);
}
