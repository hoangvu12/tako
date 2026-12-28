import type { Design } from "../../../../../../packages/shared/design/design";
import { fontsOf } from "../../../../../../packages/shared/design-drawing/files";

export interface SizedImage { pixels: Uint8ClampedArray<ArrayBuffer>; width: number; height: number; isWhole: boolean }

export type PixelWidth = number | "any";

export interface HeldFiles<Content> {
  has(file: string): boolean;
  isRightAt(file: string, pixelWidth: number): boolean;
  hold(file: string, content: Content): void;
}

type ReadFile<Content> = (botId: string, file: string, pixelWidth: number) => Promise<Content>;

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
      if (!held.isRightAt(file, pixelWidth)) held.hold(file, content);
      if (!arrived.size) next = requestAnimationFrame(tell);
      arrived.add(file);
      coming.delete(file);
    } catch (error) {
      if (isClosed) return;
      console.warn("[designs] an image or a font could not be loaded", error);
      const [wait, ...later] = waits;
      if (wait === undefined) coming.delete(file);
      else setTimeout(() => { if (!isClosed) void bring(botId, file, pixelWidth, later); }, wait);
    }
  }

  const isGoodEnough = (file: string, pixelWidth: PixelWidth, isMoving: boolean): boolean =>
    (isMoving || pixelWidth === "any" ? held.has(file) : held.isRightAt(file, pixelWidth));

  return {
    bringFonts(design: Design): void {
      if (design === shown) return;
      shown = design;
      for (const file of new Set(Object.values(design.nodes).flatMap(fontsOf))) if (!held.has(file) && !coming.has(file)) void bring(design.botId, file, 0);
    },
    bringImages(botId: string, pixelWidths: ReadonlyMap<string, PixelWidth>, isMoving: boolean): void {
      for (const [file, pixelWidth] of pixelWidths) {
        if (!coming.has(file) && !isGoodEnough(file, pixelWidth, isMoving)) void bring(botId, file, pixelWidth === "any" ? 0 : pixelWidth);
      }
    },
    close(): void {
      isClosed = true;
      cancelAnimationFrame(next);
    },
  };
}
