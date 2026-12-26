// A model missing from its engine's catalog is no reason to fall back: engines run IDs their catalog does not list.
import type { ModelSelection } from "./contracts.ts";
import { readyToRun, signedOut, type SelectableInstance } from "./default-model-selection.ts";
import { sameModelSelection } from "../../packages/shared/thread-model.ts";

export type ThreadEngine = SelectableInstance & { enabled: boolean };

export type ThreadModelFallback = "unavailable" | "signed-out";

function canRunOn(engine: ThreadEngine | undefined): engine is ThreadEngine {
  return Boolean(engine?.enabled) && engine!.snapshot.state === "available";
}

export function threadModelFallback(
  own: ModelSelection,
  botModel: ModelSelection,
  engine: (instanceId: string) => ThreadEngine | undefined,
): ThreadModelFallback | null {
  if (sameModelSelection(own, botModel)) return null;
  const mine = engine(own.instanceId);
  if (!canRunOn(mine)) return "unavailable";
  if (!signedOut(mine)) return null;
  const theirs = engine(botModel.instanceId);
  return canRunOn(theirs) && readyToRun(theirs) ? "signed-out" : null;
}
