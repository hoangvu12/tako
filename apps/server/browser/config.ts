import { z } from "zod";

import { browserEgressConfigSchema } from "./egress/policy.ts";

export const browserEngineConfigSchema = z.object({
  idleTimeoutMinutes: z.number().int().min(1).max(60).optional(), // an unused browser closes after this; 40 when unset
  egress: browserEgressConfigSchema.optional(),
});

export type BrowserEngineConfig = z.output<typeof browserEngineConfigSchema>;
