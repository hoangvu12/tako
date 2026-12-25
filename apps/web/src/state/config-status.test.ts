import { expect, it } from "vite-plus/test";

import { configStatusFromFrame } from "./config-status";
import type { ConfigStatusFrame } from "./store";

it("still offers files with @ after a live settings change", () => {
  const status = configStatusFromFrame({ language: "de", references: { files: true } } as ConfigStatusFrame);
  expect(status.references).toEqual({ files: true });
});
