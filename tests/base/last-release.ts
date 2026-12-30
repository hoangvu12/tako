import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { afterAll, beforeAll } from "vite-plus/test";

const NEWEST = "https://github.com/hoangvu12/tako/releases/latest/download/tako.tgz";
const LONGEST_DOWNLOAD_MS = 60_000, PAUSE_BEFORE_THE_SECOND_TRY_MS = 3_000, LONGEST_TRY_MS = 25_000;

export class LastRelease {
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-last-release-"));

  async arrives(): Promise<void> {
    await this.#downloads()
      .catch(async () => {
        await new Promise((resolve) => setTimeout(resolve, PAUSE_BEFORE_THE_SECOND_TRY_MS));
        await this.#downloads();
      })
      .catch((cause: unknown) => { throw new Error("the last release could not be downloaded from GitHub; this says nothing about Tako", { cause }); });
  }

  async #downloads(): Promise<void> {
    const response = await fetch(NEWEST, { signal: AbortSignal.timeout(LONGEST_TRY_MS) });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const unpacks = spawn("tar", ["-xz", "-C", this.#folder], { stdio: ["pipe", "ignore", "inherit"] }), ended = once(unpacks, "exit");
    await pipeline(Readable.fromWeb(response.body!), unpacks.stdin);
    const [code] = await ended;
    if (code !== 0) throw new Error(`tar ended with ${code}`);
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
