import { typedOpenCodeModel } from "../../../../packages/shared/opencode-model-id.ts";
import type { NoThinking, PresetNeed, ThinksPick } from "../../../../packages/shared/voice-presets.ts";
import { readyToRun, signedOut, type SelectableInstance } from "../../default-model-selection.ts";
import { thinksOnCalls } from "./on-calls.ts";

export interface TakoThinks { engines: readonly SelectableInstance[]; withoutPick: { instanceId: string; model: string } }

const canThink = (engine: SelectableInstance): boolean => thinksOnCalls(engine.driverKind) && readyToRun(engine);

export async function takoThinksWith(engines: readonly SelectableInstance[], modelWithoutPick: (able: readonly SelectableInstance[]) => Promise<TakoThinks["withoutPick"]>): Promise<TakoThinks> {
  return { engines, withoutPick: await modelWithoutPick(engines.filter(({ driverKind }) => thinksOnCalls(driverKind))) };
}

export const labelOn = ({ driverKind, models }: SelectableInstance, model: string): string | undefined =>
  models.options.find(({ id }) => id === model)?.label ?? (driverKind === "opencodeGo" ? typedOpenCodeModel(model) ?? undefined : undefined);
const has = (engine: SelectableInstance, model: string): boolean => engine.models.default === model || labelOn(engine, model) !== undefined;

export function whoThinks(pick: ThinksPick | undefined, { engines, withoutPick }: TakoThinks): { model: string; by?: SelectableInstance } {
  const model = pick?.model ?? withoutPick.model;
  const able = engines.filter((engine) => canThink(engine) && has(engine, model));
  const by = able.find(({ instanceId }) => instanceId === (pick ?? withoutPick).instanceId) ?? (pick && able.find(({ driverKind }) => driverKind === pick.engine));
  return { model, ...(by ? { by } : {}) };
}

export function whyNothingThinks(pick: ThinksPick | undefined, { engines }: TakoThinks): NoThinking {
  const ready = engines.filter(canThink);
  if (!ready.length) return "none-signed-in";
  if (!pick) return "nothing-picked";
  const picked = engines.find(({ instanceId }) => instanceId === pick.instanceId) ?? ready.find(({ driverKind }) => driverKind === pick.engine);
  return picked && canThink(picked) ? "model-gone" : "ai-not-ready";
}

export function whatThinkingNeeds(pick: ThinksPick | undefined, tako: TakoThinks): PresetNeed {
  const why = whyNothingThinks(pick, tako);
  if (!pick || why !== "ai-not-ready") return { kind: "engine", why };
  const { instanceId, engine } = pick;
  const lacksSignIn = tako.engines.some((one) => (one.instanceId === instanceId || one.driverKind === engine) && one.enabled !== false && signedOut(one));
  return { kind: "engine", why, notReady: { instanceId, engine, lacks: lacksSignIn ? "sign-in" : "setup" } };
}
