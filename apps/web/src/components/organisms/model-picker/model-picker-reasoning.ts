import type { AppState, InstanceInfo, ModelSelection } from "@/state/store";
import type { EffortLevel } from "../../../../../../packages/shared/wire";

export function effortLevelsFor(instance: InstanceInfo | undefined, model: string): readonly EffortLevel[] | undefined {
  if (!instance?.capabilities?.effortByModel) return instance?.capabilities?.effortLevels;
  return instance.models.options.find((option) => option.id === model)?.effortLevels;
}

/** ACP variant ids are opaque; their model/session declares the available choices. */
export function variantChoices(state: Pick<AppState, "instances" | "modelVariantSessions">, selection: ModelSelection, threadId: string | undefined) {
  const instance = state.instances.find((candidate) => candidate.instanceId === selection.instanceId);
  if (!instance?.capabilities?.modelVariants) return null;
  const session = threadId === undefined ? undefined : state.modelVariantSessions[threadId];
  const reported = session?.instanceId === selection.instanceId && session.model === selection.model ? session.variants : undefined;
  const options = reported?.options ?? instance.models.options.find((option) => option.id === selection.model)?.variants ?? [];
  if (!options.length && selection.variant === undefined) return null;
  return { instance, reported, options };
}
