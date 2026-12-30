import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeTempDir } from "../../apps/server/testing/cleanup.ts";

export default function compileCacheForThisRun(): () => Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), "tako-compile-cache-"));
  process.env.NODE_COMPILE_CACHE = folder;
  return () => removeTempDir(folder);
}
