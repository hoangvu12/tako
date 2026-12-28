import { z } from "zod";

import type { CheckInHandIn, CheckInLook } from "../../../packages/shared/check-in.ts";
import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";

const KEPT_MS = 14 * 24 * 60 * 60_000;

const noteSchema = z.object({
  at: z.number(), found: z.string(), checked: z.string(), goOn: z.string(),
  report: z.string().optional(), quietBecause: z.string().optional(), isUnread: z.literal(true).optional(), isFollowUp: z.literal(true).optional(),
});
export type HelperNote = z.infer<typeof noteSchema>;

export const noteOf = ({ at, kind }: Pick<CheckInLook, "at" | "kind">, { note, report, quietBecause }: CheckInHandIn, hasFailed: boolean): HelperNote =>
  ({ at, ...note, ...(kind === "follow-up" ? { isFollowUp: true } : {}), ...(report ? { report, ...(hasFailed ? { isUnread: true } : {}) } : {}), ...(quietBecause ? { quietBecause } : {}) });

export function createHelperNotes(file: string) {
  const newestFirst = (): HelperNote[] => readSavedStateOrEmpty(file, z.array(noteSchema), []);
  return {
    newestFirst,
    add(note: HelperNote): void {
      writeFileAtomic(file, JSON.stringify([note, ...newestFirst().filter(({ at }) => note.at - at <= KEPT_MS)]), { mode: 0o600 });
    },
  };
}

export type HelperNotes = ReturnType<typeof createHelperNotes>;
