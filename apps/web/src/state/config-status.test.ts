import { expect, it } from "vite-plus/test";

import { onlyKnownSettings } from "./config-status";
import type { ConfigStatus } from "./store";

it("still offers files with @ after a live settings change", () => {
  const status = onlyKnownSettings({ language: "de", references: { files: true } } as ConfigStatus);
  expect(status.references).toEqual({ files: true });
});

it("keeps the person's own rules after a live settings change", () => {
  const rules = { askFirst: ["Deleting things"], neverAsk: ["Replying to Sam"] };
  expect(onlyKnownSettings({ language: "de", permissions: { rules } } as ConfigStatus).permissions).toEqual({ rules });
});
