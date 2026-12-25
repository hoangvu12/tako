import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("node:fs", { spy: true });
vi.resetModules();
const fs = await import("node:fs");
const { DATA_DIR, ensureDataDir, writeFileAtomic } = await import("../src/state.ts");

afterEach(() => { vi.restoreAllMocks(); });

it("saves although Windows refuses the first rename because a virus scanner holds the file", () => {
  ensureDataDir();
  const file = join(DATA_DIR, "held.json");
  vi.mocked(fs.renameSync).mockImplementationOnce(() => { throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" }); });
  writeFileAtomic(file, "saved");
  expect(readFileSync(file, "utf8")).toBe("saved");
});
