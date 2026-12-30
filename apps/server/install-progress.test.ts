import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { installNpmEngine, npmModulesDir } from "./engine-install.ts";
import { type InstallProgress } from "./install-progress.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const registry = (sizes: Record<string, number | undefined>) => vi.fn(async (url: string | URL | Request) => {
  const key = decodeURIComponent(String(url).replace("https://registry.example/", ""));
  if (!(key in sizes)) return new Response("{}", { status: 404 });
  return Response.json({ dist: sizes[key] === undefined ? {} : { unpackedSize: sizes[key] } });
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe.skipIf(process.platform === "win32")("an npm install with progress", () => {
  it.each([["also asked for progress", true], ["asked for none", false]])("tells a second account's install how far it is, when the first %s", async (_first, firstWatches) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.stubGlobal("fetch", registry({ "fake-engine/1.0.0": 4_000, "fake-dep/2.0.0": 4_000 }));
    const base = mkdtempSync(join(tmpdir(), "tako-progress-"));
    try {
      const first: InstallProgress[] = [], second: InstallProgress[] = [];
      const shows = (received: number) => vi.waitFor(() => { vi.advanceTimersByTime(750); expect(second.at(-1)?.received).toBe(received); }, { timeout: 5_000, interval: 5 });
      const npm = async (args: string[]) => {
        if (args.includes("--dry-run")) return { code: 0, output: "add fake-engine 1.0.0\nadd fake-dep 2.0.0\n\nadded 2 packages in 1s\n" };
        const folder = join(npmModulesDir(args[args.indexOf("--prefix") + 1]!), "fake-engine");
        mkdirSync(folder, { recursive: true });
        for (let part = 1; part <= 4; part += 1) {
          writeFileSync(join(folder, `part-${part}`), Buffer.alloc(2_000));
          await shows(part * 2_000);
        }
        return { code: 0, output: "" };
      };
      const install = (into?: InstallProgress[]) => installNpmEngine("fake-engine", { baseDir: base, env: { PATH: process.env.PATH, npm_config_registry: "https://registry.example/" }, npm, ...(into ? { onProgress: (progress) => into.push(progress) } : {}) });
      await Promise.all([install(firstWatches ? first : undefined), install(second)]);
      for (const received of [2_000, 4_000, 6_000]) expect(second).toContainEqual({ phase: "download", received, total: 8_000 });
      expect(second.at(-1)).toEqual({ phase: "setup", received: 8_000, total: 8_000 });
      expect(first).toEqual(firstWatches ? second : []);
    } finally {
      removeTempDir(base);
    }
  });
});
