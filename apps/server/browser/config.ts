// `browserEngine` in config.json.
import { z } from "zod";

import { browserEgressConfigSchema, type BrowserEgressConfig } from "./egress/policy.ts";

export type BrowserEngineKind = "agent-browser" | "chrome";

export const browserEngineConfigSchema = z.object({
  idleTimeoutMinutes: z.number().int().min(1).max(60).optional(), // an unused browser closes after this; 40 when unset, 3 on dusk cloud
  egress: browserEgressConfigSchema.optional(),
  /** "chrome" runs the bots' browsers on dusk bot's own Chrome driver, an early test; agent-browser is the default. */
  engine: z.enum(["agent-browser", "chrome"]).optional(),
});

export interface BrowserEngineConfig {
  idleTimeoutMinutes?: number;
  egress?: BrowserEgressConfig;
  engine?: BrowserEngineKind;
}

export function browserEngineKind(cfg: { browserEngine?: BrowserEngineConfig }): BrowserEngineKind {
  return cfg.browserEngine?.engine === "chrome" ? "chrome" : "agent-browser";
}
