import { setImmediate as nextTask } from "node:timers/promises";
import { keptFilesOf, type KeptFiles } from "./kept-files.ts";
import type { DesignStore } from "./store.ts";

const BLOCK_SAVES_WITHIN_MS = 60 * 60_000;
const AFTER_START_MS = 60_000;

export function createTidying({ store, files, during }: { store: DesignStore; files: KeptFiles; during<T>(botId: string, work: () => Promise<T>): Promise<T> }) {
  const planned = new Set<string>();

  async function tidy(botId: string): Promise<void> {
    const untouchedSince = Date.now() - BLOCK_SAVES_WITHIN_MS;
    const inUse = new Set<string>();
    for (const { id } of store.list(botId)) {
      await nextTask();
      const design = store.design(botId, id);
      if (design) for (const file of keptFilesOf(design)) inUse.add(file);
    }
    if (files.removeUnused(botId, { inUse, untouchedSince }).leftForLater) plan(botId);
  }

  function plan(botId: string, after = BLOCK_SAVES_WITHIN_MS): void {
    if (planned.has(botId)) return;
    planned.add(botId);
    setTimeout(() => {
      planned.delete(botId);
      if (files.botsWithFiles().includes(botId)) during(botId, () => tidy(botId)).catch((error: Error) => console.warn(`designs: the unused images and fonts of ${botId} weren't removed: ${error.message}`));
    }, after).unref();
  }

  for (const botId of files.botsWithFiles()) plan(botId, AFTER_START_MS);
  return { tidy, plan };
}
