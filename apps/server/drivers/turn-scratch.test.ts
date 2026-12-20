import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { botBox } from "../bot-box/box.ts";
import { DATA_DIR, ensureDirs } from "../config.ts";
import type { ProviderInstance } from "../contracts.ts";
import { withScratchFolders } from "../scratch-folders.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { recordEvents } from "../testing/events.ts";
import { ClaudeDriver } from "./claude.ts";

const FAKE_CLAUDE = join(dirname(fileURLToPath(import.meta.url)), "..", "testing", "fake-claude-cli.ts");

let made: string | undefined;
let instance: ProviderInstance | undefined;

afterEach(async () => {
  await instance?.dispose?.();
  instance = undefined;
  await botBox.stop();
  if (made) await removeTempDir(made);
  made = undefined;
});

describe.skipIf(process.platform === "win32")("a boxed turn's scratch folder", () => {
  it("is bound writable at its own path, and no other conversation's is", async () => {
    ensureDirs();
    chmodSync(FAKE_CLAUDE, 0o755);
    // Outside the test HOME, as /tmp is outside a Cloud's HOME, so the box binds the folder itself.
    made = mkdtempSync(join("/tmp", "dusk-turn-scratch-"));
    const root = join(made, "takodachi-scratch");
    const argv = join(made, "bwrap-argv.txt");
    const fakeBwrap = join(made, "fake-bwrap.sh");
    writeFileSync(fakeBwrap, `#!/bin/sh\nprintf '%s\\n' "$@" >> '${argv}'\nwhile [ "$1" != "--" ]; do shift; done; shift\nexec "$@"\n`);
    chmodSync(fakeBwrap, 0o755);
    await botBox.start({
      dataDir: DATA_DIR, home: homedir(), port: 8799, denyEnv: new Set(), env: {}, log: () => {},
      detect: () => ({ box: "bwrap", reason: null, tools: { bwrap: fakeBwrap, socat: "/usr/bin/true" } }),
    });
    instance = withScratchFolders(await ClaudeDriver.create({
      instanceId: "claude-scratch", displayName: "Claude", environment: {}, enabled: true, config: { cli: FAKE_CLAUDE, permissionMode: "acceptEdits" },
    }), root);
    mkdirSync(join(root, "bot-a", "another-thread"), { recursive: true });
    const cwd = join(DATA_DIR, "task-workspaces", "bot-a", "scratch-thread");
    mkdirSync(cwd, { recursive: true });
    const recorder = recordEvents(instance.adapter);

    const { turnId } = await instance.adapter.sendTurn({ threadId: "scratch-thread", botId: "bot-a", text: "go", approvalMode: "full", cwd });
    await recorder.until((event) => event.type === "turn.completed" && event.turnId === turnId, 30_000);

    const own = join(root, "bot-a", "scratch-thread");
    expect(existsSync(own)).toBe(true);
    const lines = readFileSync(argv, "utf8").split("\n");
    const bound = lines.flatMap((line, index) => line === "--bind" && lines[index + 1] === lines[index + 2] ? [lines[index + 1]] : []);
    expect(bound).toContain(own);
    expect(lines.filter((line) => line.startsWith(root) && line !== own)).toEqual([]);
  }, 60_000);
});
