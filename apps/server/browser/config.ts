// `browserEngine` in config.json.
import { z } from "zod";

import { browserEgressConfigSchema, type BrowserEgressConfig } from "./egress/policy.ts";

export const browserEngineConfigSchema = z.object({
  idleTimeoutMinutes: z.number().int().min(1).max(60).optional(), // an unused browser closes after this; 40 when unset, 3 on dusk cloud
  egress: browserEgressConfigSchema.optional(),
});

export interface BrowserEngineConfig {
  idleTimeoutMinutes?: number;
  egress?: BrowserEgressConfig;
}
