import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";

import { readFileIfPresent, writeFileAtomic } from "../../atomic.ts";

const passesSchema = z.record(z.string(), z.object({ asSetUp: z.string(), models: z.array(z.string()) }));

function load(file: string): z.infer<typeof passesSchema> {
  try {
    return passesSchema.parse(JSON.parse(readFileIfPresent(file)?.toString("utf8") ?? "{}"));
  } catch (error) {
    console.warn("[voice] the models tried for calls could not be read, so they are tried again:", error);
    return {};
  }
}

export interface EngineAsSetUp { instanceId: string; asSetUp: string }

export function keepPassedTries(file: string) {
  let passes = load(file);
  const modelsOn = ({ instanceId, asSetUp }: EngineAsSetUp): readonly string[] => {
    const kept = passes[instanceId];
    return kept?.asSetUp === asSetUp ? kept.models : [];
  };
  function keep({ instanceId, asSetUp }: EngineAsSetUp, models: string[]): void {
    passes = { ...passes, [instanceId]: { asSetUp, models } };
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileAtomic(file, JSON.stringify(passes), { mode: 0o600 });
    } catch (error) {
      console.warn("[voice] the models tried for calls could not be kept:", error);
    }
  }
  return {
    modelsOn,
    add(engine: EngineAsSetUp, model: string): void {
      const models = modelsOn(engine);
      if (!models.includes(model)) keep(engine, [...models, model]);
    },
    remove(engine: EngineAsSetUp, model: string): void {
      const models = modelsOn(engine);
      if (models.includes(model)) keep(engine, models.filter((one) => one !== model));
    },
  };
}
