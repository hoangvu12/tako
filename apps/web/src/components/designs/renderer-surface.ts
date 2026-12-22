import type { CanvasKit, Surface } from "canvaskit-wasm";
import type { PixelSize } from "./renderer-place";

export interface BackBuffer {
  paint(size: PixelSize, mostGraphicsBytes: number, draw: (surface: Surface) => boolean): ImageBitmap | null;
  close(): void;
}

interface Graphics { surfaceOf(size: PixelSize): Surface | null; limitTo(bytes: number): void; isLost(): boolean; close(): void }

function openBackBuffer(page: OffscreenCanvas, graphics: Graphics): BackBuffer {
  let surface: Surface | null = null;
  return {
    paint(size, mostGraphicsBytes, draw) {
      if (graphics.isLost()) return null;
      if (!surface || page.width !== size.width || page.height !== size.height) {
        surface?.dispose();
        Object.assign(page, size);
        surface = graphics.surfaceOf(size);
      }
      if (!surface) return null;
      graphics.limitTo(mostGraphicsBytes);
      const isNew = draw(surface);
      if (isNew || surface.reportBackendTypeIsGPU()) surface.flush();
      return isNew ? page.transferToImageBitmap() : null;
    },
    close() {
      surface?.dispose();
      graphics.close();
    },
  };
}

function webglBackBuffer(CK: CanvasKit, onLost: () => void): BackBuffer | null {
  const page = new OffscreenCanvas(1, 1);
  const handle = CK.GetWebGLContext(page);
  const context = handle ? CK.MakeWebGLContext(handle) : null;
  if (!context) return null;
  const graphics = page.getContext("webgl2")!;
  page.addEventListener("webglcontextlost", onLost);
  return openBackBuffer(page, {
    surfaceOf: ({ width, height }) => CK.MakeOnScreenGLSurface(context, width, height, CK.ColorSpace.SRGB),
    limitTo: (bytes) => context.setResourceCacheLimitBytes(bytes),
    isLost: () => graphics.isContextLost(),
    close() {
      page.removeEventListener("webglcontextlost", onLost);
      context.releaseResourcesAndAbandonContext();
      context.delete();
      CK.deleteContext(handle);
      graphics.getExtension("WEBGL_lose_context")?.loseContext();
    },
  });
}

function softwareBackBuffer(CK: CanvasKit): BackBuffer {
  const page = new OffscreenCanvas(1, 1);
  return openBackBuffer(page, { surfaceOf: () => CK.MakeSWCanvasSurface(page), limitTo: () => undefined, isLost: () => false, close: () => undefined });
}

export const openGraphics = (CK: CanvasKit, onLost: () => void): BackBuffer => webglBackBuffer(CK, onLost) ?? softwareBackBuffer(CK);
