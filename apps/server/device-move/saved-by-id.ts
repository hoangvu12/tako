import { z } from "zod";

import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";

export function savedById<T>(path: string, entry: z.ZodType<T>): { entries: Map<string, T>; save(): void } {
  const schema = z.unknown().transform((saved) => Object.entries(saved as object)).pipe(z.array(z.tuple([z.string(), entry])));
  const entries = new Map(readSavedStateOrEmpty<Array<[string, T]>>(path, schema, []));
  return { entries, save: () => writeFileAtomic(path, `${JSON.stringify(Object.fromEntries(entries))}\n`, { mode: 0o600 }) };
}
