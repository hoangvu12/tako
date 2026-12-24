import type { Design } from "../../../../../packages/shared/design/design";
import { fontsOf } from "../../../../../packages/shared/design-drawing/files";

export interface SizedImage { pixels: Uint8ClampedArray<ArrayBuffer>; width: number; height: number; isWhole: boolean }

export interface HeldFiles<Content> {
  isSharpAt(file: string, pixelWidth: number): boolean;
  hold(file: string, content: Content): void;
}

type ReadFile<Content> = (botId: string, file: string, pixelWidth: number) => Promise<Content>;

const LEAST_PIXEL_WIDTH = 256;
const ASKS_AGAIN_AFTER_MS = [1_000, 4_000, 15_000, 60_000];

export function bringFiles<Content>(held: HeldFiles<Content>, read: ReadFile<Content>, onArrival: (arrived: ReadonlySet<string>) => void) {
  const coming = new Set<string>();
  let arrived = new Set<string>();
  let shown: Design | undefined;
  let next = 0;
  let isClosed = false;

  function tell(): void {
    const now = arrived;
    arrived = new Set();
    onArrival(now);
  }

  async function bring(botId: string, file: string, pixelWidth: number, waits = ASKS_AGAIN_AFTER_MS): Promise<void> {
    coming.add(file);
    try {
      const content = await read(botId, file, pixelWidth);
      if (isClosed) return;
      if (!held.isSharpAt(file, pixelWidth)) held.hold(file, content);
      if (!arrived.size) next = requestAnimationFrame(tell);
      arrived.add(file);
      coming.delete(file);
    } catch (error) {
      console.warn("[designs] an image or a font could not be loaded", error);
      const [wait, ...later] = waits;
      if (wait === undefined) coming.delete(file);
      else setTimeout(() => { if (!isClosed) void bring(botId, file, pixelWidth, later); }, wait);
    }
  }

  return {
    bringFonts(design: Design): void {
      if (design === shown) return;
      shown = design;
      for (const file of new Set(Object.values(design.nodes).flatMap(fontsOf))) if (!held.isSharpAt(file, 1) && !coming.has(file)) void bring(design.botId, file, 1);
    },
    /** While something moves, only an image that isn't there at all is brought. */
    bringImages(botId: string, pixelWidths: ReadonlyMap<string, number>, isMoving: boolean): void {
      for (const [file, width] of pixelWidths) {
        if (!coming.has(file) && !held.isSharpAt(file, isMoving ? 1 : width)) void bring(botId, file, Math.max(LEAST_PIXEL_WIDTH, 2 ** Math.ceil(Math.log2(width))));
      }
    },
    close(): void {
      isClosed = true;
      cancelAnimationFrame(next);
    },
  };
}
