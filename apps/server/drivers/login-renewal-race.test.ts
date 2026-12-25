import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vite-plus/test";

import type { RenewalHold, RenewalSource } from "./login-renewal.ts";

let afterFileStep = () => {};
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  const stepped = <A extends unknown[], R>(call: (...args: A) => R) => (...args: A): R => {
    try { return call(...args); } finally { afterFileStep(); }
  };
  return { ...fs, openSync: stepped(fs.openSync), readFileSync: stepped(fs.readFileSync), renameSync: stepped(fs.renameSync), linkSync: stepped(fs.linkSync), rmSync: stepped(fs.rmSync) };
});
vi.resetModules();
const { enterRenewal } = await import("./login-renewal.ts");

const GONE_PID = 4_194_303;

it("lets one program renew when others find the same abandoned lock, whichever file step they arrive at", async () => {
  const source: RenewalSource = { key: "login", due: () => true, version: () => "v1" };
  const nothing = await enterRenewal(null);
  for (let arrival = 1; arrival <= 12; arrival += 1) {
    const lockDir = mkdtempSync(join(tmpdir(), "tako-renewal-race-"));
    mkdirSync(lockDir, { recursive: true });
    writeFileSync(join(lockDir, `${createHash("sha256").update("login").digest("hex").slice(0, 24)}.lock`), `${GONE_PID} 0`);
    const entering: Promise<RenewalHold>[] = [];
    let step = 0, arriving = false;
    afterFileStep = () => {
      if (arriving) return;
      step += 1;
      if (step < arrival) return;
      arriving = true;
      entering.push(enterRenewal(source, { lockDir, waitMs: 0 }));
      arriving = false;
    };
    const first = enterRenewal(source, { lockDir, waitMs: 0 });
    afterFileStep = () => {};
    const holds = await Promise.all([first, ...entering]);
    expect(holds.filter((hold) => hold !== nothing), `others from file step ${arrival}`).toHaveLength(1);
    rmSync(lockDir, { recursive: true, force: true });
  }
});
