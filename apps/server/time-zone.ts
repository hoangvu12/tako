import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import type { SharedDoc } from "./home/docs.ts";
import { hostTimeZone } from "./turn-clock.ts";

export const TIME_ZONE_FILE = "time-zone.json";
/** How long nobody uses the app in the person's zone before a device in another zone decides it. */
export const ZONE_HANDOVER_MS = 3 * 60 * 60_000;
const STILL_USED_EVERY_MS = 15 * 60_000;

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

const savedSchema = z.object({
  timeZone: z.string().refine((zone) => knownTimeZone(zone) !== null),
  usedAt: z.number().default(0),
}).nullable();
type Saved = z.infer<typeof savedSchema>;

export interface PersonZone {
  zone(): string | undefined;
  /** The owner is using the app on a device in this zone. */
  used(timeZone: string): void;
  /** Reaches every linked device through Home: the app talks to one of them, and all of them tell time. */
  shared: SharedDoc;
}

export function createPersonZone({ dataDir, runsInIt, changed, now = Date.now, env = process.env }: {
  dataDir: string;
  /** False where the clock is already right: the desktop app's computer, or a server with TZ set. */
  runsInIt: boolean;
  changed(from: string): void;
  now?(): number;
  env?: NodeJS.ProcessEnv;
}): PersonZone {
  const file = join(dataDir, TIME_ZONE_FILE);
  let saved: Saved = null;
  try {
    saved = savedSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    saved = null;
  }
  // Assigning TZ moves Node's clock at once, and every engine, shell and browser started later inherits it.
  if (runsInIt && saved) env.TZ = saved.timeZone;

  function take(next: NonNullable<Saved>): void {
    writeFileAtomic(file, `${JSON.stringify(next)}\n`, { mode: 0o600 });
    const from = env.TZ || hostTimeZone();
    saved = next;
    if (!runsInIt || from === next.timeZone) return;
    env.TZ = next.timeZone;
    changed(from);
  }

  return {
    zone: () => saved?.timeZone,
    used(timeZone) {
      const at = now();
      if (saved && at - saved.usedAt < (saved.timeZone === timeZone ? STILL_USED_EVERY_MS : ZONE_HANDOVER_MS)) return;
      take({ timeZone, usedAt: at });
    },
    shared: {
      name: "personZone",
      stamp: () => JSON.stringify(saved),
      read: () => saved,
      write(value) {
        const next = savedSchema.parse(value);
        if (next) take(next);
      },
      merge(home, theirs) {
        const [ours, sent] = [savedSchema.parse(home), savedSchema.parse(theirs)];
        return (sent?.usedAt ?? -1) > (ours?.usedAt ?? -1) ? sent : ours;
      },
    },
  };
}
