import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, it } from "vite-plus/test";
import { isCounted, sizeProblem, SOURCE_FOLDERS } from "../file-size-limits.mjs";

const ROOT = new URL("../../", import.meta.url);

it("no listed source file grows, and no new file over 1,000 lines goes unlisted", () => {
  const files = execFileSync("git", ["ls-files", ...SOURCE_FOLDERS], { cwd: ROOT, encoding: "utf8" }).split("\n")
    .filter((file) => isCounted(file) && existsSync(new URL(file, ROOT)));
  expect(files.length).toBeGreaterThan(0);
  const problems = files.map((file) => sizeProblem(file, readFileSync(new URL(file, ROOT), "utf8"))).filter(Boolean);
  expect(problems, "See apps/server/host/README.md").toEqual([]);
});
