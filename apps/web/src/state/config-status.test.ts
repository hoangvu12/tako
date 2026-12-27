import { expect, it } from "vite-plus/test";

import { configStatusFromFrame } from "./config-status";
import type { ConfigStatusFrame } from "./store";

it("still offers files with @ after a live settings change", () => {
  const status = configStatusFromFrame({ language: "de", references: { files: true } } as ConfigStatusFrame);
  expect(status.references).toEqual({ files: true });
});

it("keeps the person's own rules after a live settings change", () => {
  const rules = { askFirst: ["Deleting things"], neverAsk: ["Replying to Sam"] };
  expect(configStatusFromFrame({ language: "de", permissions: { rules } } as ConfigStatusFrame).permissions).toEqual({ rules });
});
