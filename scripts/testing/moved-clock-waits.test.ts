import { execFileSync } from "node:child_process";
import { expect, it } from "vite-plus/test";

import { NO_LATER_THAN_ON_THE_REAL_CLOCK_MS } from "../../apps/server/testing/moved-clock.ts";
import { sourceOf } from "../../apps/server/testing/ways-in/read-source.ts";
import { LOADS_THE_MOVED_CLOCK, waitsLongerThan } from "./moved-clock-waits.ts";

const ROOT = new URL("../../", import.meta.url);

it("reads the limit of a repeated check wherever it is written, and names one it cannot read", () => {
  const text = `
    const POLL = { timeout: 45_000, interval: 200 }, SOON = { timeout: 10_000 }, MINUTE = 60_000;
    await expect.poll(read, POLL).toBe(1);
    await expect.poll(read, { ...SOON, message: "soon" }).toBe(1);
    await expect.poll(read).toBe(1);
    await vi.waitFor(check, { timeout: 2 * MINUTE });
    await vi.waitUntil(check, 31_000);
    await expect.poll(read, { ...POLL, timeout: 30_000 }).toBe(1);
    await expect.poll(read, { timeout: longest() }).toBe(1);`;
  expect(waitsLongerThan(30_000, { file: "a.ts", text })).toEqual(["a.ts:3 45 s", "a.ts:6 120 s", "a.ts:7 31 s", "a.ts:9 a limit this check cannot read"]);
});

it("a test on the moved clock repeats no check for longer than 30 seconds", () => {
  const files = execFileSync("git", ["grep", "-lE", LOADS_THE_MOVED_CLOCK, "--", "apps/*.ts"], { cwd: ROOT, encoding: "utf8" }).trim().split("\n");
  expect(files).toContain("apps/server/testing/moved-clock.test.ts");
  const tooLong = files.flatMap((file) => waitsLongerThan(NO_LATER_THAN_ON_THE_REAL_CLOCK_MS, sourceOf(file)));
  expect(tooLong, "Give the check a plain limit of at most 30 s; after a move, use clock.happensBy(dueAt, lateMs, check) from apps/server/testing/moved-clock.ts").toEqual([]);
});
