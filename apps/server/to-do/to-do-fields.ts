import { z } from "zod";

import { TO_DO_CHARS, TO_DO_STATES, TO_DO_WAITS_FOR, type ToDoChange, type ToDoInput } from "../../../packages/shared/to-do.ts";

const words = (max: number) => z.string().transform((text) => text.replace(/\s+/g, " ").trim()).pipe(z.string().max(max));
const name = words(TO_DO_CHARS.name).pipe(z.string().min(1));

const localMinute = z.string().regex(/T([01]\d|2[0-3]):[0-5]\d$/).refine((value) => z.iso.date().safeParse(value.slice(0, value.indexOf("T"))).success);
export const dayOrMinute = z.union([z.iso.date(), localMinute], "a local day or a local day and time, like 2027-01-05T10:00");

const MORE = {
  line: words(TO_DO_CHARS.line).optional(),
  nextStep: words(TO_DO_CHARS.nextStep).optional(),
  notes: z.string().trim().max(TO_DO_CHARS.notes).optional(),
  waitsFor: z.enum(TO_DO_WAITS_FOR).nullable().optional(),
  state: z.enum(TO_DO_STATES).optional(),
  canActNow: z.boolean().optional(),
  heldUpBy: z.array(z.string()).max(20).optional(),
  due: z.iso.date().nullable().optional(),
  checkAgain: dayOrMinute.nullable().optional(),
  source: words(TO_DO_CHARS.source).optional(),
};

export const TO_DO_INPUT = { name, ...MORE };
export const TO_DO_CHANGE = { name: name.optional(), ...MORE, sameAs: z.string().optional() };
export const TO_DO_SEARCH = { q: z.string().optional().describe("Only items with all of these words") };
export const toDoInputSchema: z.ZodType<ToDoInput> = z.strictObject(TO_DO_INPUT);
export const toDoChangeSchema: z.ZodType<ToDoChange> = z.strictObject(TO_DO_CHANGE).refine((change) => Object.keys(change).length > 0, "Send at least one field.");
