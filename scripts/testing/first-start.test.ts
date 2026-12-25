import { existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

describe("a second start", () => {
  it("finds the folder the first one made", () => {
    const folder = join(tmpdir(), "first-start");
    const found = existsSync(folder);
    mkdirSync(folder, { recursive: true });
    expect(found).toBe(true);
  });
});
