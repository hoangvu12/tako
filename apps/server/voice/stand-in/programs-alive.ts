import { spawnSync } from "node:child_process";
import path from "node:path";

export function programsAlive(program: string): number {
  const name = path.basename(program);
  const { stdout } = process.platform === "win32"
    ? spawnSync("tasklist", ["/FI", `IMAGENAME eq ${name}`, "/NH", "/FO", "CSV"], { encoding: "utf8" })
    : spawnSync("pgrep", ["-x", name], { encoding: "utf8" });
  return stdout.split("\n").filter((line) => process.platform === "win32" ? line.includes(name) : line).length;
}
