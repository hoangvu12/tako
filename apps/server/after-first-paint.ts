import type { Server } from "node:http";

const AFTER_FIRST_PAINT_DELAY_MS = 2_500;

export function whenFirstSnapshotServed(server: Server): Promise<void> {
  return new Promise((resolve) => {
    const onRequest: Parameters<Server["on"]>[1] = (req, res) => {
      const path = (req.url ?? "").split("?")[0];
      if (path !== "/api/boot") return;
      server.off("request", onRequest);
      res.once("close", resolve);
    };
    server.on("request", onRequest);
  });
}

export async function afterFirstPaint(
  steps: ReadonlyArray<() => void>,
  options: { served: Promise<void>; delayMs?: number; stopped?: () => boolean },
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    options.served,
    new Promise<void>((resolve) => { timer = setTimeout(resolve, options.delayMs ?? AFTER_FIRST_PAINT_DELAY_MS); }),
  ]);
  clearTimeout(timer);
  for (const step of steps) {
    await new Promise<void>((resolve) => setImmediate(resolve));
    if (options.stopped?.()) return;
    try {
      step();
    } catch (error) {
      console.warn(`start-up work failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
