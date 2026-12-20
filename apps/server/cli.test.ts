import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { applyStartupPreferences, formatSessions, main, parseArgs, runOnboardingCommand, serverEntry, type CliOptions } from "./cli.ts";
import { browserSignInLines, pairingBlock, qrToString } from "./cli-pairing.ts";
import { commandHelp, USAGE } from "./cli-usage.ts";
import { SetupCancelled } from "./cli-prompts.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { workerPort } from "./testing/worker-port.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const setup = vi.hoisted(() => ({ runSetup: vi.fn(), isSetupComplete: vi.fn(), readCliStartup: vi.fn(), saveCliStartup: vi.fn() }));
vi.mock("./cli-setup.ts", () => setup);

describe("duskbot command line", () => {
  it("update --help and version --help show that command's help, not unknown argument", async () => {
    for (const command of ["update", "version"]) {
      const out = vi.spyOn(console, "log").mockImplementation(() => {});
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        expect(await main([command, "--help"])).toBe(0);
        expect(out.mock.calls.flat().join("\n")).toContain(`duskbot ${command} [--check]`);
        expect(err).not.toHaveBeenCalled();
      } finally {
        out.mockRestore();
        err.mockRestore();
      }
    }
  });

  it("parses commands and flags, and explains mistakes", () => {
    const serve = parseArgs(["serve", "--port", "9001", "--data-dir", "/tmp/x", "--label", "cab mini", "--tailscale", "--no-pair"], {});
    // --data-dir is resolved against the platform: C:\tmp\x on Windows.
    expect(serve).toMatchObject({ command: "serve", port: 9001, dataDir: resolve("/tmp/x"), label: "cab mini", tailscale: true, pair: false });
    expect(parseArgs(["pair", "--client", "--public-url", "https://h/"], {})).toMatchObject({ command: "pair", client: true, publicUrl: "https://h" });
    expect(parseArgs(["sessions", "revoke", "abc"], {})).toMatchObject({ command: "sessions", revoke: "abc" });
    expect(parseArgs([], { DUSK_PORT: "8123" })).toMatchObject({ command: "start", port: 8123 });
    expect(parseArgs(["--port", "8125", "--no-open", "--local"], {})).toMatchObject({ command: "start", port: 8125, open: false, local: true });
    expect(parseArgs(["--help"], {})).toMatchObject({ command: "help" });
    expect(parseArgs(["-h"], {})).toMatchObject({ command: "help" });
    expect(parseArgs(["--local", "--tailscale"], {})).toHaveProperty("error");
    expect(parseArgs(["dance"], {})).toEqual({ error: 'unknown command "dance"' });
    expect(parseArgs(["serve", "--port"], {})).toEqual({ error: "--port needs a value" });
    expect(parseArgs(["serve", "--port", "70000"], {})).toEqual({ error: "--port must be 1-65535" });
    expect(parseArgs(["pair", "--public-url", "mini.example"], {})).toEqual({ error: "--public-url must start with http:// or https://" });
    expect(parseArgs(["serve", "--bogus"], {})).toEqual({ error: 'unknown argument "--bogus"' });
    expect(parseArgs(["serve", "--tunnel"], {})).toEqual({ error: 'unknown argument "--tunnel"' });
    expect(parseArgs(["setup", "--data-dir", "/tmp/cli-setup"], {})).toMatchObject({ command: "setup", dataDir: resolve("/tmp/cli-setup") });
    expect(parseArgs(["start", "--port", "8125", "--no-pair"], {})).toMatchObject({ command: "start", port: 8125, pair: false });
    expect(parseArgs(["login"], {})).toEqual({ error: 'unknown command "login"' });
    expect(parseArgs(["browser", "install", "--with-deps"], {})).toMatchObject({ command: "browser", browserAction: "install", withDeps: true });
    expect(parseArgs(["browser", "status"], {})).toMatchObject({ command: "browser", browserAction: "status" });
    expect(parseArgs(["browser", "setup"], {})).toMatchObject({ command: "browser", browserAction: "setup" });
    expect(parseArgs(["browser"], {})).toEqual({ error: "browser needs an action: install, status or setup" });
    expect(parseArgs(["service", "install", "--domain", "maus.example.com", "--port", "8799"], {})).toMatchObject({ command: "service", serviceAction: "install", domain: "maus.example.com", port: 8799 });
    expect(parseArgs(["service", "uninstall"], {})).toMatchObject({ command: "service", serviceAction: "uninstall" });
    expect(parseArgs(["service", "install", "--sentinel"], {})).toMatchObject({ command: "service", serviceAction: "install", sentinel: true });
    expect(parseArgs(["serve", "--sentinel"], {})).toEqual({ error: expect.stringContaining("--sentinel") });
    expect(parseArgs(["service"], {})).toEqual({ error: expect.stringContaining("service needs one of") });
    expect(parseArgs(["serve", "--domain", "Maus.Example.com"], {})).toMatchObject({ command: "serve", domain: "maus.example.com" });
    expect(parseArgs(["serve", "--domain", "localhost"], {})).toEqual({ error: expect.stringContaining("bare hostname") });
    expect(parseArgs(["serve", "--domain", "maus.example.com", "--tailscale"], {})).toEqual({ error: expect.stringContaining("--domain already gives") });
  });

  it("takes the phone kind non-interactively, because a scripted pair never sees the chooser", () => {
    expect(parseArgs(["pair", "--phone", "android"], {})).toMatchObject({ command: "pair", phone: "android" });
    expect(parseArgs(["pair", "--phone", "iOS"], {})).toMatchObject({ phone: "ios" });
    expect(parseArgs(["pair", "--phone", "blackberry"], {})).toEqual({ error: expect.stringContaining("ios or android") });
    expect(parseArgs(["push", "test"], {})).toMatchObject({ command: "push", pushAction: "test" });
    // QA: `duskbot pair --help` printed "unknown argument" and the whole help
    expect(commandHelp("pair")).toContain("duskbot pair  [--label NAME]");
    expect(commandHelp("pair")).toContain("--phone ios|android pairs");
    expect(commandHelp("pair")).not.toContain("duskbot serve");
    expect(commandHelp("push")).toContain("push test");
    expect(commandHelp("nonsense")).toBe(USAGE);
    expect(parseArgs(["push"], {})).toMatchObject({ command: "push" });
  });

  it("prints a scannable block with the link, or says where to type the code", () => {
    const block = pairingBlock({ code: "ABCD-EFGH-JKLM", url: "https://mini.example/pair#code=ABCD-EFGH-JKLM", expiresAt: Date.now() + 60_000 });
    expect(block).toContain("pairing code:  ABCD-EFGH-JKLM");
    expect(block).toContain("web browser:   https://mini.example/pair#code=ABCD-EFGH-JKLM");
    expect(block).toMatch(/[▀▄█]/);
    const noUrl = pairingBlock({ code: "ABCD-EFGH-JKLM", url: null, expiresAt: Date.now(), hint: "set DUSK_PUBLIC_URL" });
    expect(noUrl).toContain("/pair on the address you use");
    expect(noUrl).toContain("set DUSK_PUBLIC_URL");
    expect(qrToString("https://example.com").length).toBeGreaterThan(200);
  });

  it("adds a link that signs in a browser on this computer, which is no longer the owner by being here", () => {
    const local = "http://127.0.0.1:8799/pair#code=ABCD-EFGH-JKLM";
    const block = pairingBlock({ code: "ABCD-EFGH-JKLM", url: null, localUrl: local, expiresAt: Date.now() + 60_000, hint: "set DUSK_PUBLIC_URL" });
    expect(block).toContain(`this computer: ${local}`);
    expect(block).toContain("/pair on the address you use");
    expect(block).not.toContain(qrToString(local));
    const guided = browserSignInLines(local, "ABCD-EFGH-JKLM", Date.now() + 60_000);
    expect(guided).toContain(local);
    expect(guided).toContain("ABCD-EFGH-JKLM");
    expect(guided).toContain("duskbot pair");
  });

  // a "phone app:" sign-in invite is taken by the phone app as a pairing it is not
  it("never offers its sign-in code as a phone-app link, and names the command that pairs a phone", () => {
    const out = pairingBlock({ code: "ABCD-EFGH-JKLM", url: "https://mini.example/pair#code=ABCD-EFGH-JKLM", expiresAt: Date.now() + 60_000 });
    expect(out).not.toContain("phone app:");
    expect(out).not.toContain("duskbot://");
    expect(out).toContain("signs in a web browser");
    expect(out).toContain("duskbot pair --phone ios");
  });

  it("lists sessions as a table with relative last-seen times", () => {
    const now = Date.parse("2026-09-05T12:00:00Z");
    const table = formatSessions([
      { id: "a1", label: "My MacBook", scopes: ["admin", "client"], lastSeenAt: now - 30_000, expiresAt: now + 86_400_000 },
      { id: "b2", label: "", scopes: ["client"], lastSeenAt: now - 3 * 3_600_000, expiresAt: now + 86_400_000 },
    ], now);
    expect(table).toContain("My MacBook");
    expect(table).toContain("(unnamed)");
    expect(table).toMatch(/a1\s+My MacBook\s+admin\s+just now/);
    expect(table).toMatch(/b2\s+\(unnamed\)\s+client\s+3 h ago/);
    expect(table).toContain("sessions revoke <id>");
  });

  it("finds the server next to itself: bundled index.js in a package, the TypeScript source in a checkout", () => {
    const checkout = serverEntry(SERVER_DIR);
    expect(checkout.args[0]).toBe("--experimental-strip-types");
    expect(checkout.args[1]).toBe(join(SERVER_DIR, "index.ts"));
    expect(checkout.skillsDir).toBe(join(SERVER_DIR, "..", "..", "skills"));
  });

  it("serve: starts the server, prints the pairing link, and stops on SIGTERM", async () => {
    const home = mkdtempSync(join(tmpdir(), "dusk-cli-serve-"));
    const port = workerPort(21000, 9000);
    const child = spawn(process.execPath, ["--experimental-strip-types", join(SERVER_DIR, "duskbot.ts"), "serve", "--port", String(port), "--data-dir", join(home, "data"), "--label", "cli test", "--public-url", "https://mini.example"], {
      cwd: join(SERVER_DIR, "..", ".."),
      env: { DUSK_DISABLE_MODEL_CATALOG_FETCH: "1", PATH: dirname(process.execPath), DUSK_TEST_SEALED_PATH: "1", HOME: home, USERPROFILE: home, DUSK_WEBHOOK_PORT: String(port + 1), DUSK_BROWSER_CONNECTION: join(home, "browser-connection.json") },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (c) => (out += String(c)));
    child.stderr.on("data", (c) => (out += String(c)));
    try {
      const deadline = Date.now() + 60_000;
      while (!out.includes("web browser:") && Date.now() < deadline && child.exitCode === null) await new Promise((r) => setTimeout(r, 200));
      expect(out).toContain(`Takodachi is running on http://127.0.0.1:${port}, reachable at https://mini.example`);
      expect(out).toMatch(/pairing code:  [A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/);
      expect(out).toContain("web browser:   https://mini.example/pair#code=");
      expect(out).toMatch(/[▀▄█]/);
      const descriptor: any = await (await fetch(`http://127.0.0.1:${port}/.well-known/duskbot/environment`)).json();
      expect(descriptor.label).toBe("cli test");
      const pairing: any = await (await fetch(`http://127.0.0.1:${port}/api/auth/pairing`)).json();
      expect(pairing.pairings.length).toBeGreaterThanOrEqual(1);
    } finally {
      child.kill("SIGTERM");
      await waitForExit(child, { signal: "SIGTERM" });
      await removeTempDir(home);
    }
    let dead = false;
    try {
      await fetch(`http://127.0.0.1:${port}/api/health`);
    } catch {
      dead = true;
    }
    expect(dead).toBe(true);
  }, 90_000);
});

describe("terminal onboarding commands", () => {
  const inputTty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  const outputTty = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
  const terminal = (enabled: boolean) => {
    Object.defineProperty(process.stdin, "isTTY", { value: enabled, configurable: true });
    Object.defineProperty(process.stdout, "isTTY", { value: enabled, configurable: true });
  };
  afterEach(() => {
    if (inputTty) Object.defineProperty(process.stdin, "isTTY", inputTty);
    else Reflect.deleteProperty(process.stdin, "isTTY");
    if (outputTty) Object.defineProperty(process.stdout, "isTTY", outputTty);
    else Reflect.deleteProperty(process.stdout, "isTTY");
    vi.unstubAllEnvs();
    vi.resetAllMocks();
  });
  const command = (name: "setup" | "start") => parseArgs([name, "--data-dir", join(process.env.HOME!, "onboarding"), "--port", "18451"], {}) as CliOptions;
  const io = () => ({ log: vi.fn(), error: vi.fn(), ask: vi.fn() });
  const preserveEnv = () => vi.stubEnv("DUSK_DATA_DIR", process.env.DUSK_DATA_DIR);
  const phoneSetup = vi.fn<NonNullable<NonNullable<Parameters<typeof runOnboardingCommand>[3]>["phoneSetup"]>>();
  const running = vi.fn().mockResolvedValue(false);
  const open = vi.fn().mockResolvedValue(true);
  const flow = { phoneSetup, running, open };
  beforeEach(() => {
    phoneSetup.mockImplementation(async (options) => ({ options }));
    running.mockResolvedValue(false);
    open.mockResolvedValue(true);
  });

  it("runs explicit setup once and explains how to start without launching a server", async () => {
    terminal(true);
    preserveEnv();
    const options = command("setup");
    const output = io();
    const serve = vi.fn();
    setup.runSetup.mockImplementation(async () => {
      expect(process.env.DUSK_DATA_DIR).toBe(options.dataDir);
      return true;
    });
    expect(await runOnboardingCommand(options, output, serve, flow)).toBe(0);
    expect(setup.runSetup).toHaveBeenCalledWith({ dataDir: options.dataDir, port: options.port });
    expect(setup.isSetupComplete).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
    expect(output.log).toHaveBeenCalledWith(expect.stringContaining("Start with: duskbot"));
    expect(phoneSetup).toHaveBeenCalledOnce();
    expect(setup.saveCliStartup).toHaveBeenCalledWith(options.dataDir, { access: "local" });
  });

  it("starts after first-time setup and passes through the requested serve options", async () => {
    terminal(true);
    preserveEnv();
    const options = command("start");
    setup.isSetupComplete.mockResolvedValue(false);
    setup.runSetup.mockResolvedValue(true);
    const serve = vi.fn().mockResolvedValue(0);
    expect(await runOnboardingCommand(options, io(), serve, flow)).toBe(0);
    expect(setup.runSetup).toHaveBeenCalledOnce();
    expect(serve).toHaveBeenCalledWith({ ...options, guided: true });
  });

  it("uses completed setup without prompting even when start has no terminal", async () => {
    terminal(false);
    preserveEnv();
    setup.isSetupComplete.mockResolvedValue(true);
    const serve = vi.fn().mockResolvedValue(7);
    expect(await runOnboardingCommand(command("start"), io(), serve, flow)).toBe(7);
    expect(setup.runSetup).not.toHaveBeenCalled();
    expect(serve).toHaveBeenCalledOnce();
  });

  it.each(["setup", "start"] as const)("refuses an unconfigured %s without a terminal", async (name) => {
    terminal(false);
    preserveEnv();
    setup.isSetupComplete.mockResolvedValue(false);
    const output = io();
    const serve = vi.fn();
    expect(await runOnboardingCommand(command(name), output, serve, flow)).toBe(1);
    expect(setup.runSetup).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
    expect(output.error).toHaveBeenCalledWith(expect.stringContaining("interactive terminal"));
  });

  it.each([false, new SetupCancelled()])("does not start after setup is cancelled (%s)", async (result) => {
    terminal(true);
    preserveEnv();
    setup.isSetupComplete.mockResolvedValue(false);
    if (result instanceof Error) setup.runSetup.mockRejectedValue(result);
    else setup.runSetup.mockResolvedValue(result);
    const serve = vi.fn();
    expect(await runOnboardingCommand(command("start"), io(), serve, flow)).toBe(130);
    expect(serve).not.toHaveBeenCalled();
  });

  it("persists an explicitly chosen phone route and uses it on later starts without prompts", async () => {
    terminal(true);
    preserveEnv();
    const options = command("start");
    setup.isSetupComplete.mockResolvedValue(true);
    phoneSetup.mockResolvedValue({ options: { ...options, tailscale: true, client: true }, phone: "android" });
    const serve = vi.fn().mockResolvedValue(0);
    await runOnboardingCommand(options, io(), serve, flow);
    expect(setup.saveCliStartup).toHaveBeenCalledWith(options.dataDir, { access: "tailscale", phone: "android" });
    expect(serve).toHaveBeenLastCalledWith(expect.objectContaining({ tailscale: true, phone: "android", guided: true }));
    phoneSetup.mockClear();
    setup.readCliStartup.mockReturnValue({ access: "tailscale", phone: "android" });
    await runOnboardingCommand(options, io(), serve, flow);
    expect(phoneSetup).not.toHaveBeenCalled();
    expect(serve).toHaveBeenLastCalledWith(expect.objectContaining({ tailscale: true, phone: "android" }));
  });

  it("keeps the provider setup but does not start if phone setup is cancelled", async () => {
    terminal(true);
    preserveEnv();
    setup.runSetup.mockResolvedValue(true);
    phoneSetup.mockRejectedValue(new SetupCancelled());
    const serve = vi.fn();
    const output = io();
    expect(await runOnboardingCommand(command("start"), output, serve, flow)).toBe(130);
    expect(serve).not.toHaveBeenCalled();
    expect(setup.saveCliStartup).not.toHaveBeenCalled();
    expect(output.log).toHaveBeenCalledWith(expect.stringContaining("already saved is kept"));
  });

  it("reopens an already-running workspace without setup, pairing, or a second server", async () => {
    terminal(true);
    preserveEnv();
    running.mockResolvedValue(true);
    const serve = vi.fn();
    expect(await runOnboardingCommand(command("start"), io(), serve, flow)).toBe(0);
    expect(open).toHaveBeenCalledWith(18451);
    expect(setup.runSetup).not.toHaveBeenCalled();
    expect(phoneSetup).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
  });

  it("honors --no-pair and --no-open without saving an access choice", async () => {
    terminal(true);
    preserveEnv();
    setup.isSetupComplete.mockResolvedValue(true);
    const serve = vi.fn().mockResolvedValue(0);
    await runOnboardingCommand({ ...command("start"), pair: false, open: false }, io(), serve, flow);
    expect(phoneSetup).not.toHaveBeenCalled();
    expect(setup.saveCliStartup).not.toHaveBeenCalled();
    expect(serve).toHaveBeenCalledWith(expect.objectContaining({ pair: false, open: false }));
  });

  it("does not claim --local changed an already-running public workspace", async () => {
    terminal(true);
    preserveEnv();
    running.mockResolvedValue(true);
    const output = io();
    const serve = vi.fn();
    expect(await runOnboardingCommand({ ...command("start"), local: true }, output, serve, flow)).toBe(1);
    expect(output.error).toHaveBeenCalledWith(expect.stringContaining("current connection was not changed"));
    expect(open).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
  });

  it("does not persist a credential-bearing explicit URL even when phone setup is skipped", async () => {
    terminal(true);
    preserveEnv();
    setup.isSetupComplete.mockResolvedValue(true);
    const options = { ...command("start"), publicUrl: "https://user:secret@example.com" };
    const serve = vi.fn();
    await expect(runOnboardingCommand(options, io(), serve, flow)).rejects.toThrow("address was not saved");
    expect(setup.saveCliStartup).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
  });
});

describe("saved startup access", () => {
  const options = () => parseArgs([], {}) as CliOptions;
  it("keeps local launches local and supports a one-time local override", () => {
    expect(applyStartupPreferences(options(), { access: "local" })).toMatchObject({ tailscale: false, publicUrl: undefined });
    expect(applyStartupPreferences({ ...options(), local: true }, { access: "tailscale", phone: "ios" })).toMatchObject({ tailscale: false, phone: undefined });
  });
  it("starts a saved hosted-tunnel choice on this computer only", () => {
    expect(applyStartupPreferences(options(), { access: "tunnel", phone: "ios" })).toMatchObject({ tailscale: false, publicUrl: undefined });
  });
  it("explicit route flags take priority over saved settings", () => {
    expect(applyStartupPreferences({ ...options(), publicUrl: "https://maus.example" }, { access: "tailscale" })).toMatchObject({ publicUrl: "https://maus.example", tailscale: false });
  });
  it("refuses a saved URL that embeds a credential or points to localhost", () => {
    for (const publicUrl of ["https://localhost", "https://user:secret@example.com", "https://example.com/pair#code=secret"])
      expect(() => applyStartupPreferences(options(), { access: "public-url", publicUrl })).toThrow("not a valid HTTPS origin");
  });
});

const exited = (child: ChildProcess) => (child.exitCode !== null ? Promise.resolve(child.exitCode) : new Promise<number | null>((done) => child.once("exit", (code) => done(code))));

describe.skipIf(process.platform === "win32")("serve --domain", () => {
  it("runs a managed Caddy for the domain and serves the pairing link there", async () => {
    const home = mkdtempSync(join(tmpdir(), "dusk-cli-domain-"));
    const dataDir = join(home, "data");
    mkdirSync(dataDir, { recursive: true });
    const fake = join(home, "fake-caddy");
    writeFileSync(fake, `#!/bin/sh\necho "$@" > "${join(home, "caddy-args.txt")}"\necho $$ > "${join(home, "caddy.pid")}"\nexec sleep 300\n`, { mode: 0o755 });
    const port = workerPort(21000, 9000);
    const child = spawn(process.execPath, ["--experimental-strip-types", join(SERVER_DIR, "duskbot.ts"), "serve", "--domain", "dusk.example.test", "--port", String(port), "--data-dir", dataDir], {
      cwd: join(SERVER_DIR, "..", ".."),
      env: { PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), DUSK_TEST_SEALED_PATH: "1", HOME: home, USERPROFILE: home, DUSK_WEBHOOK_PORT: String(port + 1), DUSK_BROWSER_CONNECTION: join(home, "browser-connection.json"), DUSK_CADDY_PATH: fake },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout?.on("data", (chunk) => (out += String(chunk)));
    child.stderr?.on("data", (chunk) => (out += String(chunk)));
    try {
      const deadline = Date.now() + 60_000;
      while (!out.includes("web browser:") && Date.now() < deadline && child.exitCode === null) await new Promise((r) => setTimeout(r, 200));
      expect(out).toContain(`Takodachi is running on http://127.0.0.1:${port}, reachable at https://dusk.example.test`);
      expect(out).toContain("https: Caddy serves https://dusk.example.test");
      expect(out).toContain("web browser:   https://dusk.example.test/pair#code=");
      const args = readFileSync(join(home, "caddy-args.txt"), "utf8").trim();
      expect(args).toMatch(/^run --config .*Caddyfile --adapter caddyfile$/);
      const caddyfile = readFileSync(join(dataDir, "caddy", "Caddyfile"), "utf8");
      expect(caddyfile).toContain("dusk.example.test {");
      expect(caddyfile).toContain(`reverse_proxy 127.0.0.1:${port}`);
      expect(caddyfile).toContain(`reverse_proxy 127.0.0.1:${port + 1}`);
    } finally {
      // Cleanup must not mask the real failure: a server that never reached
      // the Caddy step has no pid file, and the assertions above already
      // named what actually went wrong.
      const caddyPid = existsSync(join(home, "caddy.pid")) ? Number(readFileSync(join(home, "caddy.pid"), "utf8").trim() || "0") : 0;
      child.kill("SIGTERM");
      await exited(child);
      await new Promise((r) => setTimeout(r, 300));
      if (caddyPid) expect(() => process.kill(caddyPid, 0)).toThrow();
      await removeTempDir(home);
    }
  }, 120_000);
});
