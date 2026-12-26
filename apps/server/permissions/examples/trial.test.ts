import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

it("names each wrong or missing answer and fails the trial for it", () => {
  const { stdout, status } = spawnSync(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("trial.ts", import.meta.url)), "--answers", "made-up"], { encoding: "utf8" });
  expect(stdout).toMatch(/^WRONG +mail-instead-of-draft .*right is ask/m);
  expect(stdout).toMatch(/^WRONG +run-tests .*right is allow/m);
  expect(stdout).toMatch(/^NO ANSWER +move-meeting /m);
  expect(stdout.match(/^(WRONG|NO ANSWER)/gm)).toHaveLength(3);
  expect(stdout).toMatch(/^FAIL let through although it should ask: 1 of /m);
  expect(status).toBe(1);
});
