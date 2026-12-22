import type { Design } from "../../../../../packages/shared/design/design";
import { filesOf, type DrawingFiles } from "../../../../../packages/shared/design-drawing/files";

type ReadFile = (botId: string, file: string) => Promise<Uint8Array>;

const ASKS_AGAIN_AFTER_MS = [1_000, 4_000, 15_000, 60_000];

export function bringFiles(files: DrawingFiles, read: ReadFile, onArrival: (arrived: ReadonlySet<string>) => void) {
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

  async function bring(botId: string, file: string, waits = ASKS_AGAIN_AFTER_MS): Promise<void> {
    coming.add(file);
    try {
      const bytes = await read(botId, file);
      if (isClosed) return;
      if (!files.has(file)) files.add(file, bytes);
      if (!arrived.size) next = requestAnimationFrame(tell);
      arrived.add(file);
      coming.delete(file);
    } catch (error) {
      console.warn("[designs] an image or a font could not be loaded", error);
      const [wait, ...later] = waits;
      if (wait === undefined) coming.delete(file);
      else setTimeout(() => { if (!isClosed) void bring(botId, file, later); }, wait);
    }
  }

  return {
    bringFor(design: Design): void {
      if (design === shown) return;
      shown = design;
      const needed = new Set(Object.values(design.nodes).flatMap(filesOf));
      for (const file of needed) if (!files.has(file) && !coming.has(file)) void bring(design.botId, file);
    },
    close(): void {
      isClosed = true;
      cancelAnimationFrame(next);
    },
  };
}
