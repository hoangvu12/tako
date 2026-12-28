import { createHash } from "node:crypto";
import { z } from "zod";

import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";

export interface Yeses {
  has(step: string): boolean;
  add(step: string): unknown;
}

export interface ScriptYeses {
  of(scriptId: string, askFirst: readonly string[]): Yeses;
  keepOnly(scriptIds: readonly string[]): void;
}

const savedYeses = z.record(z.string(), z.array(z.string()));

export function createScriptYeses(file: string): ScriptYeses {
  let yeses = readSavedStateOrEmpty(file, savedYeses, {});
  const save = () => writeFileAtomic(file, `${JSON.stringify(yeses)}\n`, { mode: 0o600 });
  return {
    of(scriptId, askFirst) {
      const underTheseRules = (step: string) => createHash("sha256").update(JSON.stringify([step, askFirst])).digest("hex");
      return {
        has: (step) => yeses[scriptId]?.includes(underTheseRules(step)) === true,
        add(step) {
          const known = yeses[scriptId] ?? [], yes = underTheseRules(step);
          if (known.includes(yes)) return;
          yeses = { ...yeses, [scriptId]: [...known, yes] };
          save();
        },
      };
    },
    keepOnly(scriptIds) {
      const kept = Object.entries(yeses).filter(([id]) => scriptIds.includes(id));
      if (kept.length === Object.keys(yeses).length) return;
      yeses = Object.fromEntries(kept);
      save();
    },
  };
}
