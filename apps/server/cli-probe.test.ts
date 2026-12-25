import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { testCliBinary } from "./cli-probe.ts";
import { OpenCodeDriver } from "./drivers/acp/opencode-go.ts";

it("offers the install steps for a CLI that is missing, without the server-only download pins", async () => {
  const result = await testCliBinary("tako-missing-cli-for-this-test", OpenCodeDriver);
  expect(result.ok).toBe(false);
  expect(result.install?.command).toEqual(OpenCodeDriver.install?.command);
  expect(OpenCodeDriver.install?.standalone).toBeDefined();
  expect(result.install).not.toHaveProperty("standalone");
});

it.skipIf(process.platform === "win32")("shows what a CLI that fails wrote about it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tako-cli-probe-"));
  try {
    const cli = join(dir, "broken-cli");
    writeFileSync(cli, "#!/bin/sh\necho 'needs Node 20 or newer' >&2\nexit 3\n", { mode: 0o755 });
    expect(await testCliBinary(cli, undefined)).toEqual({ ok: false, message: "CLI exited with error 3: needs Node 20 or newer" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
