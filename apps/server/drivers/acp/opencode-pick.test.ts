import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";

import { openCodeCommand, probeOpenCodeVersion, type OpenCodePickDeps } from "./opencode-pick.ts";
import { OPENCODE_STANDALONE } from "./opencode-release.ts";

const PINNED = "/data/tools/standalone/opencode/bin/opencode";
const deps = (version: string | null, own: string | null = PINNED, found: string | undefined = "/usr/local/bin/opencode", pinnedVersion: string | null = OPENCODE_STANDALONE.version): OpenCodePickDeps =>
  ({ own: () => own, found: () => found, version: async (program) => (program === found ? version : pinnedVersion) });

describe("which OpenCode a turn runs", () => {
  it("runs the app's pinned build when the copy on PATH is older, since OpenCode Go refuses an old one's requests", async () => {
    expect(await openCodeCommand("opencode", "/usr/local/bin", deps("1.2.0"))).toEqual({ command: "/data/tools/standalone/opencode/bin/opencode", env: OPENCODE_STANDALONE.runEnv });
    expect((await openCodeCommand("opencode", undefined, deps(null))).command, "a copy that gives no version").toBe("/data/tools/standalone/opencode/bin/opencode");
  });

  it.skipIf(process.platform === "win32")("runs an older copy as it is when the pinned build is not here, and downloads nothing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "old-opencode-"));
    const fetched = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetched);
    try {
      writeFileSync(join(dir, "opencode"), "#!/bin/sh\necho 1.2.0\n", { mode: 0o755 });
      expect(await openCodeCommand("opencode", dir)).toEqual({ command: "opencode" });
      expect(fetched).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps the person's copy when the pinned build will not start here (a Windows spawn refusal fails every turn in milliseconds)", async () => {
    expect(await openCodeCommand("opencode", undefined, deps("1.2.0", PINNED, "C:\\Users\\a\\bin\\opencode.exe", null))).toEqual({ command: "opencode" });
  });

  it("keeps the person's copy when it is as new or newer, a path they typed, or when the pinned build is not here", async () => {
    expect(await openCodeCommand("opencode", undefined, deps(`opencode ${OPENCODE_STANDALONE.version}`))).toEqual({ command: "opencode" });
    expect(await openCodeCommand("opencode", undefined, deps("9.0.0"))).toEqual({ command: "opencode" });
    expect(await openCodeCommand("/opt/opencode/bin/opencode", undefined, deps("1.0.0"))).toEqual({ command: "/opt/opencode/bin/opencode" });
    expect(await openCodeCommand("opencode", undefined, deps("1.0.0", null))).toEqual({ command: "opencode" });
    expect(await openCodeCommand("opencode", undefined, { ...deps("1.0.0"), found: () => undefined }), "nothing on PATH but the app's own").toEqual({ command: "opencode" });
  });
});

it.skipIf(process.platform === "win32")("asks a copy for its version again after it gave none", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tako-opencode-slow-"));
  try {
    const program = join(dir, "opencode");
    writeFileSync(program, `#!/bin/sh\n[ -e "${dir}/awake" ] && echo 9.9.9\n`, { mode: 0o755 });
    expect(await probeOpenCodeVersion(program)).toBeNull();
    writeFileSync(join(dir, "awake"), "");
    expect(await probeOpenCodeVersion(program)).toBe("9.9.9");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
