import { join } from "node:path";
import { z } from "zod";

import { readSavedStateOrEmpty, writeFileAtomic } from "./atomic.ts";
import type { SharedDoc } from "./home/docs.ts";
import { hostTimeZone } from "./turn-clock.ts";

export const TIME_ZONE_FILE = "time-zone.json";
export const IDLE_BEFORE_OTHER_ZONE_WINS_MS = 3 * 60 * 60_000;
const SAVE_USE_EVERY_MS = 15 * 60_000;

/** An IANA Area/Location name (or UTC) the runtime knows, as a browser reports it; null for an offset, an abbreviation
 * such as "IST" (which ICU still takes) or anything else. */
export function knownTimeZone(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 64 || (value !== "UTC" && !/^[A-Za-z][\w+-]*(\/[\w+-]+){1,2}$/.test(value))) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

const sameZone = (one: string, other: string) => {
  const [a, b] = [one, other].map((timeZone) => new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone);
  return a === b;
};

const savedSchema = z.object({
  timeZone: z.string().refine((zone) => knownTimeZone(zone) !== null),
  usedAt: z.number().default(0),
}).nullable();
type Saved = z.infer<typeof savedSchema>;

export interface PersonZone {
  zone(): string | undefined;
  ownerActiveIn(timeZone: string): void;
  shared: SharedDoc;
}

export function createPersonZone({ dataDir, setsServerClock, changed, now = Date.now, env = process.env }: {
  dataDir: string;
  setsServerClock: boolean;
  changed(): void;
  now?(): number;
  env?: NodeJS.ProcessEnv;
}): PersonZone {
  const file = join(dataDir, TIME_ZONE_FILE);
  let saved = readSavedStateOrEmpty<Saved>(file, savedSchema, null);
  // Assigning TZ moves Node's clock at once, and every engine, shell and browser started later inherits it.
  if (setsServerClock && saved) env.TZ = saved.timeZone;

  function take(next: NonNullable<Saved>): void {
    writeFileAtomic(file, `${JSON.stringify(next)}\n`, { mode: 0o600 });
    saved = next;
    if (!setsServerClock || sameZone(env.TZ || hostTimeZone(), next.timeZone)) return;
    env.TZ = next.timeZone;
    changed();
  }

  return {
    zone: () => knownTimeZone(env.TZ) ?? saved?.timeZone,
    ownerActiveIn(timeZone) {
      const usedAt = now();
      if (!saved) return take({ timeZone, usedAt });
      const idle = usedAt - saved.usedAt;
      if (sameZone(saved.timeZone, timeZone)) {
        if (idle >= SAVE_USE_EVERY_MS) take({ ...saved, usedAt });
      } else if (idle >= IDLE_BEFORE_OTHER_ZONE_WINS_MS) take({ timeZone, usedAt });
    },
    shared: {
      name: "personZone",
      stamp: () => JSON.stringify(saved),
      read: () => saved,
      write(value) {
        const next = savedSchema.parse(value);
        if (next) take({ ...next, usedAt: Math.min(next.usedAt, now()) });
      },
      merge(home, theirs) {
        const [ours, sent] = [savedSchema.parse(home), savedSchema.parse(theirs)];
        return (sent?.usedAt ?? -1) > (ours?.usedAt ?? -1) ? sent : ours;
      },
    },
  };
}
