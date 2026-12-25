import type { ModelCatalog } from "./contracts.ts";
import { codexListedModel } from "./drivers/codex-catalog.ts";
import type { BotRecord, Store, TaskPatch } from "./store.ts";

type Engine = { instanceId: string; driverKind: string; models: ModelCatalog };
type Bots = Pick<Store, "bots" | "patchBot" | "patchTask">;

export function moveCodexModels(store: Bots, engines: readonly Engine[]): void {
  for (const engine of engines) {
    if (engine.driverKind !== "codex") continue;
    const renamed = (selection: BotRecord["modelSelection"] | undefined) => {
      if (selection?.instanceId !== engine.instanceId) return undefined;
      const model = codexListedModel(engine.models, selection.model);
      return model ? { ...selection, model } : undefined;
    };
    for (const bot of store.bots) {
      const own = renamed(bot.modelSelection);
      if (own) store.patchBot(bot.id, { modelSelection: own });
      for (const task of bot.tasks ?? []) {
        const modelSelection = renamed(task.modelSelection);
        if (modelSelection) store.patchTask(bot.id, task.threadId, { modelSelection } satisfies TaskPatch);
      }
    }
  }
}
