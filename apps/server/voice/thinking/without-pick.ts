import type { ModelCatalog, ModelSelection } from "../../contracts.ts";
import { fastModelFor } from "../../turn-route.ts";

interface Ai { models: ModelCatalog; quickModelsUsable?: () => boolean }

export function thinksWithoutPick({ instanceId, model }: ModelSelection, ai: Ai | null | undefined, refused: ReadonlySet<string>): { instanceId: string; model: string } {
  const quick = ai?.quickModelsUsable?.() === false ? undefined : fastModelFor(ai?.models, model, refused);
  return { instanceId, model: quick ?? model };
}
