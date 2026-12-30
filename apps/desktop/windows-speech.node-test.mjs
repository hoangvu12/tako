import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(new URL("./resources/windows-speech.ps1", import.meta.url));

const pwsh = spawnSync("pwsh", ["-NoProfile", "-Command", "exit 0"], { encoding: "utf8" }).status === 0;

test("the script parses without syntax errors", { skip: !pwsh && "needs pwsh" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "windows-speech-parse-"));
  try {
    const check = join(dir, "check.ps1");
    writeFileSync(check, "param([string]$Path)\n$tokens = $null; $errors = $null\n[void][System.Management.Automation.Language.Parser]::ParseFile($Path, [ref]$tokens, [ref]$errors)\n$errors | ForEach-Object { $_.Message }\nexit $errors.Count\n");
    const run = spawnSync("pwsh", ["-NoProfile", "-File", check, scriptPath], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
