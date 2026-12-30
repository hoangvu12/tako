import { z } from "zod";

export const partSchema = z.strictObject({ from: z.number().min(0), to: z.number().positive() }).refine(({ from, to }) => to > from);
