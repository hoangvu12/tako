import type { AnyProviderDriver, InstanceConfigMap, ProviderInstance, TextGenerationUsage } from "../../contracts.ts";
import type { SelectableInstance } from "../../default-model-selection.ts";
import { configIdentity } from "../../tested-ai.ts";
import { CallRefused } from "../contract.ts";
import { callTools } from "../job-tools.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";
import type { PickedModel } from "./call-tools.ts";
import { chatThinker } from "./chat-service.ts";
import type { Thinker } from "./contract.ts";
import { engineThinker } from "./engine-session.ts";
import { keepPassedTries, type EngineAsSetUp } from "./passed-tries.ts";
import { UsesNoFunctions } from "./warm-up.ts";

export interface ThinkersDeps {
  instance(id: string): ProviderInstance | null | undefined;
  configs(): InstanceConfigMap;
  drivers: readonly AnyProviderDriver[];
  file: string;
}

type Engine = Pick<SelectableInstance, "instanceId" | "snapshot">;
type ModelId = string;

export interface Thinkers {
  on(engine: Engine, picked: PickedModel, used: (usage: TextGenerationUsage) => void): Thinker;
  passedOn(engine: Engine): readonly ModelId[];
  usedNoFunctions(engine: Engine, model: ModelId): boolean;
  tryOut(engine: Engine, picked: PickedModel): Promise<void>;
}

const LONGEST_TRY_MS = 30_000;

export function createThinkers(deps: ThinkersDeps): Thinkers {
  const passed = keepPassedTries(deps.file), withoutFunctions = new Set<string>();
  const asNow = ({ instanceId, snapshot }: Engine): EngineAsSetUp => ({ instanceId, asSetUp: `${configIdentity(deps.configs()[instanceId])} ${snapshot.version ?? ""}` });
  const nameOf = (engine: EngineAsSetUp, model: ModelId) => JSON.stringify([engine, model]);

  function thinkerOn({ instanceId }: Engine, picked: PickedModel, used: (usage: TextGenerationUsage) => void): Thinker {
    const complete = deps.instance(instanceId)?.adapter.chatCompletion;
    if (complete) return chatThinker({ complete, ...picked, used });
    const entry = deps.configs()[instanceId], driver = entry && deps.drivers.find(({ driverKind }) => driverKind === entry.driver);
    if (!driver) throw new CallRefused("service", "the AI picked to think is not set up here", { need: { kind: "engine", why: "ai-not-ready" } });
    return engineThinker({
      driver, ...picked, used,
      input: {
        instanceId, displayName: entry.displayName, environment: entry.environment ?? {}, enabled: true,
        config: entry.config === undefined ? driver.defaultConfig() : driver.decodeConfig(entry.config),
      },
    });
  }

  const on: Thinkers["on"] = (engine, picked, used) => ({
    async open(input, signal) {
      const tried = asNow(engine), { model } = picked;
      try {
        const line = await thinkerOn(engine, picked, used).open(input, signal);
        withoutFunctions.delete(nameOf(tried, model));
        passed.add(tried, model);
        return line;
      } catch (error) {
        if (error instanceof UsesNoFunctions) {
          withoutFunctions.add(nameOf(tried, model));
          passed.remove(tried, model);
        }
        throw error;
      }
    },
  });

  return {
    on,
    passedOn: (engine) => passed.modelsOn(asNow(engine)),
    usedNoFunctions: (engine, model) => withoutFunctions.has(nameOf(asNow(engine), model)),
    async tryOut(engine, picked) {
      const line = await on(engine, picked, () => {}).open({ instructions: "You are being tried out for voice calls.", tools: callTools(CALL_LOOK_UPS) }, AbortSignal.timeout(LONGEST_TRY_MS));
      await line.close();
    },
  };
}
