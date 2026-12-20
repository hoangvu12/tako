import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { removeTempDir } from "./testing/cleanup.ts";
import { commandKeyRoute, OLDER_DEVICE, runCommandRoute, runOnDevice, serveDeviceCommands } from "./device-commands.ts";
import { DeviceLinkError, type LinkRoute } from "./device-link/route.ts";

type Served = (input: { command: string; timeoutSeconds: number }) => Promise<unknown>;
type Entry = { route: LinkRoute<any, any>; handler: (input: unknown, caller: { id: string; address: string }) => Promise<unknown> };

const windows = process.platform === "win32";
let scratch: string;
let run: Served;

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function device(id: string): Map<string, Entry> {
  const routes = new Map<string, Entry>();
  serveDeviceCommands({ id, handle: (route, handler) => { routes.set(route.name, { route, handler: handler as Entry["handler"] }); } }, { commandDir: scratch, url: "http://127.0.0.1:9" });
  return routes;
}

function linkTo(pick: (deviceId: string, route: string) => Map<string, Entry>, before?: (route: string, input: unknown) => void) {
  return {
    call: async (deviceId: string, route: LinkRoute<any, any>, input: unknown) => {
      const entry = pick(deviceId, route.name).get(route.name);
      if (!entry) throw new DeviceLinkError(404, "No such device link route.");
      before?.(route.name, input);
      return route.output.parse(await entry.handler(entry.route.input.parse(input), { id: "home", address: "127.0.0.1" }));
    },
  };
}

const SECRETS = { values: { "⟦dusk:TOKEN:0123456789abcdef⟧": "fake-device-value" }, mask: ["fake-device-value"] };

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "dusk-device-commands-"));
  const entry = device("this-device").get(runCommandRoute.name)!;
  run = (input) => entry.handler(runCommandRoute.input.parse(input), { id: "caller", address: "127.0.0.1" }).then((output) => runCommandRoute.output.parse(output));
});

afterEach(() => vi.useRealTimers());

afterAll(() => removeTempDir(scratch));

describe(`run_command on this Device (${windows ? "PowerShell" : "the login shell"})`, () => {
  it("returns the command's output and exit code", async () => {
    const command = windows ? "Write-Output $PSVersionTable.PSEdition; [Console]::Error.WriteLine('warned'); exit 3" : "echo $0; echo warned >&2; exit 3";
    const ran = await run({ command, timeoutSeconds: 30 }) as { exitCode: number; stdout: string; stderr: string; timedOut: boolean };
    expect(ran).toMatchObject({ exitCode: 3, timedOut: false });
    if (windows) expect(ran.stdout.trim()).toMatch(/^(Desktop|Core)$/);
    else expect(ran.stdout.trim()).toBe(userInfo().shell || "/bin/sh");
    expect(ran.stderr.trim()).toBe("warned");
  });

  it("stops a command over its timeout together with what it started, and says it timed out", async () => {
    const pidFile = join(scratch, "child.pid");
    const command = windows
      ? `$child = Start-Process -PassThru -WindowStyle Hidden -FilePath powershell.exe -ArgumentList '-NoProfile','-Command','Start-Sleep 300'; Set-Content -LiteralPath '${pidFile}' $child.Id; Start-Sleep 300`
      : `sleep 300 & echo $! > '${pidFile}'; wait`;
    const ran = await run({ command, timeoutSeconds: 3 }) as { timedOut: boolean };
    expect(ran.timedOut).toBe(true);
    const child = Number(readFileSync(pidFile, "utf8").trim());
    await expect.poll(() => alive(child), { timeout: 10_000 }).toBe(false);
  }, 60_000);
});

describe("a command with saved secrets on another Device", () => {
  const marker = (name: string) => join(scratch, `${name}.ran`);
  const command = (name: string) => `echo ran >> '${marker(name)}'`;
  const lines = (name: string) => existsSync(marker(name)) ? readFileSync(marker(name), "utf8").trim().split(/\r?\n/u) : [];

  it("runs on the Device it was sealed for", async () => {
    const pc = device("pc");
    const ran = await runOnDevice(linkTo(() => pc), "pc", { command: command("sealed"), timeoutSeconds: 30 }, SECRETS, 30_000);
    expect(ran.exitCode).toBe(0);
    expect(lines("sealed")).toEqual(["ran"]);
  });

  it("runs nothing when the payload was sealed for another Device's id", async () => {
    const laptop = device("laptop");
    await expect(runOnDevice(linkTo(() => laptop), "pc", { command: command("other-id"), timeoutSeconds: 30 }, SECRETS, 30_000))
      .rejects.toThrow("sealed for another device, so nothing was run");
    expect(lines("other-id")).toEqual([]);
  });

  it("runs nothing when the payload was sealed to a key the Device no longer has", async () => {
    const before = device("pc"), restarted = device("pc");
    const link = linkTo((_id, route) => route === commandKeyRoute.name ? before : restarted);
    await expect(runOnDevice(link, "pc", { command: command("rotated"), timeoutSeconds: 30 }, SECRETS, 30_000))
      .rejects.toThrow("sealed for another key of this device, which restarted since, so nothing was run");
    expect(lines("rotated")).toEqual([]);
  });

  it("runs nothing when the payload arrives after it expired", async () => {
    const pc = device("pc");
    vi.useFakeTimers({ toFake: ["Date"] });
    const late = linkTo(() => pc, (route) => { if (route === runCommandRoute.name) vi.setSystemTime(Date.now() + 5 * 60_000); });
    await expect(runOnDevice(late, "pc", { command: command("late"), timeoutSeconds: 30 }, SECRETS, 30_000))
      .rejects.toThrow("expired before they arrived, so nothing was run");
    expect(lines("late")).toEqual([]);
  });

  it("runs a sealed payload once, and never for another command", async () => {
    const pc = device("pc");
    let sent: unknown;
    await runOnDevice(linkTo(() => pc, (route, input) => { if (route === runCommandRoute.name) sent = input; }), "pc", { command: command("once"), timeoutSeconds: 30 }, SECRETS, 30_000);
    const handler = pc.get(runCommandRoute.name)!.handler;
    const replay = (input: unknown) => handler(runCommandRoute.input.parse(input), { id: "home", address: "127.0.0.1" });
    await expect(replay(sent)).rejects.toThrow("already used once, so nothing was run");
    await expect(replay({ ...(sent as object), command: command("swapped") })).rejects.toThrow("sealed for another command, so nothing was run");
    expect(lines("once")).toEqual(["ran"]);
    expect(lines("swapped")).toEqual([]);
  });

  it("runs nothing on a Device whose dusk has no way to take secrets, and says to update it", async () => {
    const older = device("older");
    older.delete(commandKeyRoute.name);
    await expect(runOnDevice(linkTo(() => older), "older", { command: command("older"), timeoutSeconds: 30 }, SECRETS, 30_000)).rejects.toThrow(OLDER_DEVICE);
    expect(lines("older")).toEqual([]);
  });
});
