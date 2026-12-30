import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { afterAll, beforeAll } from "vite-plus/test";

const NEWEST = "https://github.com/hoangvu12/tako/releases/latest/download/tako.tgz";
const LONGEST_DOWNLOAD_MS = 60_000;

export class LastRelease {
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-last-release-"));

  async arrives(): Promise<void> {
    const response = await fetch(NEWEST);
    if (!response.ok) throw new Error(`the last released version could not be downloaded: ${response.status}`);
    const unpacks = spawn("tar", ["-xz", "-C", this.#folder], { stdio: ["pipe", "ignore", "inherit"] }), ended = once(unpacks, "exit");
    await pipeline(Readable.fromWeb(response.body!), unpacks.stdin);
    const [code] = await ended;
    if (code !== 0) throw new Error(`the last released version could not be unpacked: ${code}`);
  }

  get command(): string[] {
    return [process.execPath, join(this.#folder, "package/dist-server/index.js")];
  }

  goes(): void {
    rmSync(this.#folder, { recursive: true, force: true });
  }
}

export function lastReleaseForThisFile(): LastRelease {
  const release = new LastRelease();
  beforeAll(() => release.arrives(), LONGEST_DOWNLOAD_MS);
  afterAll(() => release.goes());
  return release;
}
