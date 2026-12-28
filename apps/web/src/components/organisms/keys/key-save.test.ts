import { expect, it, vi } from "vite-plus/test";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api }));

import { checkKey } from "./key-save";

it("names a refused address instead of an unknown status", async () => {
  api.mockResolvedValueOnce({ ok: false, reason: "address" });
  const check = await checkKey("openaiCompat");
  expect(check.ok).toBe(false);
  expect(check.text).toContain("https");
  expect(check.text).not.toContain("?");
});
