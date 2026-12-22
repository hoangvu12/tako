import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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

function served(id: string) {
  const routes = new Map<string, Entry>();
  const commands = serveDeviceCommands({ id, handle: (route, handler) => { routes.set(route.name, { route, handler: handler as Entry["handler"] }); } }, { commandDir: scratch, url: "http://127.0.0.1:9" });
  return { routes, commands };
}

const device = (id: string): Map<string, Entry> => served(id).routes;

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

const SECRETS = { "⟦dusk:TOKEN:0123456789abcdef⟧": { value: "fake-device-value", mask: ["fake-device-value"] } };

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "dusk-device-commands-"));
  const entry = device("this-device").get(runCommandRoute.name)!;
  run = (input) => entry.handler(runCommandRoute.input.parse(input), { id: "caller", address: "127.0.0.1", reachedAt: "127.0.0.1" }).then((output) => runCommandRoute.output.parse(output));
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

  it("runs on a Device whose clock is 5 minutes ahead", async () => {
    const pc = device("pc");
    vi.useFakeTimers({ toFake: ["Date"] });
    const ahead = linkTo(() => pc, (route) => { if (route === runCommandRoute.name) vi.setSystemTime(Date.now() + 5 * 60_000); });
    expect((await runOnDevice(ahead, "pc", { command: command("ahead"), timeoutSeconds: 30 }, SECRETS, 30_000)).exitCode).toBe(0);
    expect(lines("ahead")).toEqual(["ran"]);
  });

  it("runs on a Device whose clock is 5 minutes behind, and refuses a replay for as long as the payload would be let in", async () => {
    const pc = device("pc");
    vi.useFakeTimers({ toFake: ["Date"] });
    let sent: unknown;
    const behind = linkTo(() => pc, (route, input) => { if (route === runCommandRoute.name) { sent = input; vi.setSystemTime(Date.now() - 5 * 60_000); } });
    expect((await runOnDevice(behind, "pc", { command: command("behind"), timeoutSeconds: 30 }, SECRETS, 30_000)).exitCode).toBe(0);
    vi.setSystemTime(Date.now() + 8 * 60_000);
    const handler = pc.get(runCommandRoute.name)!.handler;
    await expect(handler(runCommandRoute.input.parse(sent), { id: "home", address: "127.0.0.1" })).rejects.toThrow("already used once, so nothing was run");
    expect(lines("behind")).toEqual(["ran"]);
  });

  it("runs nothing when the Device's clock is 10 minutes or more off", async () => {
    const pc = device("pc");
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const [name, off] of [["late", 11], ["early", -11], ["edge", 10]] as const) {
      const skewed = linkTo(() => pc, (route) => { if (route === runCommandRoute.name) vi.setSystemTime(Date.now() + off * 60_000); });
      await expect(runOnDevice(skewed, "pc", { command: command(name), timeoutSeconds: 30 }, SECRETS, 30_000))
        .rejects.toThrow("10 minutes or more away from this device's clock, so nothing was run");
      expect(lines(name)).toEqual([]);
    }
  });

  it("still refuses a replay in the last millisecond a payload is let in", async () => {
    const pc = device("pc");
    vi.useFakeTimers({ toFake: ["Date"] });
    let sent: unknown;
    const last = linkTo(() => pc, (route, input) => { if (route === runCommandRoute.name) { sent = input; vi.setSystemTime(Date.now() + 10 * 60_000 - 1); } });
    expect((await runOnDevice(last, "pc", { command: command("last"), timeoutSeconds: 30 }, SECRETS, 30_000)).exitCode).toBe(0);
    const handler = pc.get(runCommandRoute.name)!.handler;
    await expect(handler(runCommandRoute.input.parse(sent), { id: "home", address: "127.0.0.1" })).rejects.toThrow("already used once, so nothing was run");
    expect(lines("last")).toEqual(["ran"]);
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

describe.skipIf(windows)("tako-secret's access while a command with saved secrets runs on a Device", () => {
  const ALPHA = "⟦dusk:ALPHA:0123456789abcdef⟧", BETA = "⟦dusk:BETA:fedcba9876543210⟧";
  const TWO = { [ALPHA]: { value: "fake-alpha-value", mask: ["fake-alpha-value"] }, [BETA]: { value: "fake-beta-value", mask: ["fake-beta-value"] } };

  async function started(name: string, then: string, timeoutSeconds: number) {
    const tokenFile = join(scratch, `${name}.token`);
    const pc = served("pc");
    const command = `printf %s "$DUSK_PLACEHOLDER_TOKEN" > '${tokenFile}'; ${then} # ${ALPHA} ${BETA}`;
    let settled = false;
    const ran = runOnDevice(linkTo(() => pc.routes), "pc", { command, timeoutSeconds }, TWO, 60_000).finally(() => { settled = true; });
    await expect.poll(() => existsSync(tokenFile) && readFileSync(tokenFile, "utf8").length > 0, { timeout: 10_000 }).toBe(true);
    return { commands: pc.commands, ran, bearer: `Bearer ${readFileSync(tokenFile, "utf8")}`, settled: () => settled };
  }

  it("gives a request only the values and masks of its own placeholders", async () => {
    const release = join(scratch, "resolver.release");
    const { commands, ran, bearer } = await started("resolver", `while [ ! -e '${release}' ]; do sleep 0.1; done`, 30);
    expect(commands.secretRun(bearer, { argv: ["/bin/echo", ALPHA], env: {} }))
      .toEqual({ status: 200, body: { argv: ["/bin/echo", "fake-alpha-value"], env: {}, mask: ["fake-alpha-value"] } });
    expect(commands.secretRun(bearer, { argv: ["/bin/echo", "⟦dusk:GAMMA:00000000000000aa⟧"], env: {} })).toMatchObject({ status: 400 });
    writeFileSync(release, "");
    expect((await ran).exitCode).toBe(0);
  }, 30_000);

  it("masks the command's own token in what it prints", async () => {
    const { ran, bearer } = await started("printed", `printf 'token=%s\\n' "$DUSK_PLACEHOLDER_TOKEN"`, 30);
    const { stdout } = await ran;
    expect(stdout).toContain("token=••••••\n");
    expect(stdout).not.toContain(bearer.slice("Bearer ".length));
  }, 30_000);

  it("refuses the token once the command's timeout passes, even while what it started keeps its output open", async () => {
    const holder = `'${process.execPath}' -e "require('child_process').spawn('sleep', ['5'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }).unref()"`;
    const { commands, ran, bearer, settled } = await started("stalled", holder, 1);
    expect(commands.holds(bearer)).toBe(true);
    await expect.poll(() => commands.holds(bearer), { timeout: 3_000 }).toBe(false);
    expect(settled()).toBe(false);
    expect(commands.secretRun(bearer, { argv: ["/bin/echo", ALPHA], env: {} })).toMatchObject({ status: 400 });
    expect((await ran).timedOut).toBe(true);
  }, 30_000);
});
