import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vite-plus/test";

export function emptyFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "tako-test-folder-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  return folder;
}
