// A model missing from its engine's catalog is no reason to fall back: engines run IDs their catalog does not list.
import type { ModelSelection } from "./contracts.ts";
import type { SelectableInstance } from "./default-model-selection.ts";
import { sameModelSelection } from "../../packages/shared/thread-model.ts";

export type ThreadEngine = SelectableInstance & { enabled: boolean };

function canRunOn(engine: ThreadEngine | undefined): engine is ThreadEngine {
  return Boolean(engine?.enabled) && engine!.snapshot.state === "available";
}

export function threadModelFallback(
  own: ModelSelection,
  botModel: ModelSelection,
  engine: (instanceId: string) => ThreadEngine | undefined,
): "unavailable" | null {
  return sameModelSelection(own, botModel) || canRunOn(engine(own.instanceId)) ? null : "unavailable";
}
