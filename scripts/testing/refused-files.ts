import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const oxlintPackage = createRequire(createRequire(import.meta.url).resolve("vite-plus/package.json")).resolve("oxlint/package.json");
const OXLINT = join(dirname(oxlintPackage), "bin/oxlint");

export function refusedFiles(config: string, cwd: string, folders: string[]): Set<string> {
  const { stdout, stderr } = spawnSync(process.execPath, [OXLINT, "-c", config, "-f", "json", ...folders], { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
  if (!stdout.trimStart().startsWith("{")) throw new Error(`the linter did not answer: ${stdout}${stderr}`);
  return new Set((JSON.parse(stdout) as { diagnostics: { filename: string }[] }).diagnostics.map(({ filename }) => filename.replaceAll("\\", "/")));
}
