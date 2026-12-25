import { expect, it } from "vite-plus/test";

import { placeOffered } from "@/lib/place";
import { configStatusFromFrame } from "./config-status";
import type { ConfigStatusFrame } from "./store";

it("still offers files with @, and no This computer where there is none, after a live settings change", () => {
  const status = configStatusFromFrame({ language: "de", references: { files: true }, offersThisComputer: false } as ConfigStatusFrame);
  expect(status.references).toEqual({ files: true });
  expect(placeOffered("local", status)).toBe(false);
});
