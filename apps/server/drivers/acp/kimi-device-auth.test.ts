// Every process here is the offline fake kimi in a disposable HOME: no real Kimi, no Moonshot call, no credentials.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { ProviderInstance } from "../../contracts.ts";
import { serverInstallFor } from "../../engine-install.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { KimiAgentDriver } from "./kimi.ts";

const FAKE_KIMI = fileURLToPath(new URL("../../testing/fake-kimi-login-cli.ts", import.meta.url));
const CODE = "QKXP-7M4D";
const PAGE = `https://www.kimi.com/code/authorize_device?user_code=${CODE}`;

describe("Kimi on a server without a terminal", () => {
  it("installs with Moonshot's npm package when the server has npm, else with Moonshot's own installer", () => {
    expect(serverInstallFor(KimiAgentDriver.install, true)).toEqual({ package: "@moonshot-ai/kimi-code" });
    expect(serverInstallFor(KimiAgentDriver.install, false, "linux")).toEqual({ script: true });
  });
});

describe.skipIf(process.platform === "win32")("Kimi Code sign-in with a device code", () => {
  let home: string;
  let instances: ProviderInstance[];
  const kimi = async (mode: string, environment: Record<string, string> = {}) => {
    const instance = await KimiAgentDriver.create({
      instanceId: "kimi", displayName: "Kimi", enabled: true,
      config: KimiAgentDriver.decodeConfig({ cli: FAKE_KIMI }),
      // A stray Moonshot key must not reach the subscription login.
      environment: { HOME: home, USERPROFILE: home, TAKO_DEVICE_AUTH_FIXTURE: "1", FAKE_KIMI_MODE: mode, MOONSHOT_API_KEY: "sk-fixture-must-not-leak", ...environment },
    });
    instances.push(instance);
    return instance;
  };
  const calls = () => readFileSync(join(home, "fake-kimi-calls.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  const credential = (root = join(home, ".kimi-code")) => join(root, "credentials", "kimi-code.json");

  beforeEach(() => {
    chmodSync(FAKE_KIMI, 0o755);
    home = mkdtempSync(join(tmpdir(), "tako-kimi-device-"));
    instances = [];
  });
  afterEach(async () => {
    await Promise.all(instances.map((instance) => instance.dispose()));
    await removeTempDir(home);
  });

  it("shows Moonshot's page and code, then confirms the sign-in the driver's own check reads", async () => {
    const instance = await kimi("success");
    expect((await instance.snapshot()).authenticated).toBe(false);
    const start = await instance.startAuthentication!();
    expect(start).toMatchObject({ phase: "waiting", authorizationUrl: PAGE, userCode: CODE, flowId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    await expect.poll(() => instance.getAuthentication!(start.flowId!), { timeout: 5_000 })
      .toEqual({ phase: "succeeded", flowId: start.flowId, authorizationUrl: null, expiresAt: null });
    expect(existsSync(credential())).toBe(true);
    expect((await instance.snapshot()).authenticated).toBe(true);
    const logins = calls().filter((call) => call.args[0] === "login");
    expect(logins).toEqual([{ args: ["login"], home, kimiHome: join(home, ".kimi-code"), moonshotKey: null }]);
  });

  it("signs in to the instance's own KIMI_CODE_HOME, and reads it there", async () => {
    const kimiHome = join(home, "work-kimi");
    const instance = await kimi("success", { KIMI_CODE_HOME: kimiHome });
    const start = await instance.startAuthentication!();
    await expect.poll(async () => (await instance.getAuthentication!(start.flowId!)).phase, { timeout: 5_000 }).toBe("succeeded");
    expect(existsSync(credential(kimiHome))).toBe(true);
    expect(existsSync(credential())).toBe(false);
    expect((await instance.snapshot()).authenticated).toBe(true);
  });

  it("confirms a kimi.ai sign-in, which Kimi saves under its own token name", async () => {
    const instance = await kimi("global");
    const start = await instance.startAuthentication!();
    expect(start).toMatchObject({ authorizationUrl: `https://www.kimi.ai/code/authorize_device?user_code=${CODE}`, userCode: CODE });
    await expect.poll(async () => (await instance.getAuthentication!(start.flowId!)).phase, { timeout: 5_000 }).toBe("succeeded");
    expect(existsSync(credential())).toBe(false);
    expect((await instance.snapshot()).authenticated).toBe(true);
  });

  it("does not count another file in Kimi's credentials folder as a sign-in", async () => {
    mkdirSync(join(home, ".kimi-code", "credentials"), { recursive: true });
    writeFileSync(join(home, ".kimi-code", "credentials", "kimi-code-env-0123456789abcdef.json.tmp.1.x"), "{}");
    writeFileSync(join(home, ".kimi-code", "credentials", "other-provider.json"), "{}");
    expect((await (await kimi("waiting")).snapshot()).authenticated).toBe(false);
  });

  it("does not count a sign-in Kimi revoked, which it keeps with empty tokens", async () => {
    mkdirSync(join(home, ".kimi-code", "credentials"), { recursive: true });
    writeFileSync(credential(), JSON.stringify({ access_token: "", refresh_token: "", expires_at: 0, scope: "", token_type: "", expires_in: 0 }));
    expect((await (await kimi("waiting")).snapshot()).authenticated).toBe(false);
  });

  it("shows the new code Kimi prints once the first expires", async () => {
    const instance = await kimi("renew");
    const start = await instance.startAuthentication!();
    expect(start).toMatchObject({ authorizationUrl: PAGE, userCode: CODE });
    await expect.poll(async () => (await instance.getAuthentication!(start.flowId!)).userCode, { timeout: 5_000 }).toBe("RW7N-2KQ9");
    expect(await instance.getAuthentication!(start.flowId!)).toMatchObject({
      phase: "waiting", authorizationUrl: "https://www.kimi.com/code/authorize_device?user_code=RW7N-2KQ9",
    });
  });

  it("shows a page without the CLI's other query values", async () => {
    const instance = await kimi("extra");
    const start = await instance.startAuthentication!();
    expect(start).toMatchObject({ authorizationUrl: PAGE, userCode: CODE });
    expect(JSON.stringify(start)).not.toContain("secret-token");
  });

  it.each([
    ["expired", "The Kimi sign-in code expired. Start sign-in again for a new code."],
    ["denied", "Kimi sign-in was declined in the browser. Start sign-in again to try once more."],
    ["crash", "Kimi sign-in did not finish. Check the server's connection, then try again."],
    ["no-credential", "Kimi finished sign-in but did not confirm a Kimi Code account. Refresh Settings and try again."],
  ])("ends a %s sign-in with one plain message and none of the CLI's words", async (mode, message) => {
    const instance = await kimi(mode);
    const start = await instance.startAuthentication!();
    await expect.poll(async () => (await instance.getAuthentication!(start.flowId!)).phase, { timeout: 5_000 }).toBe("failed");
    const status = await instance.getAuthentication!(start.flowId!);
    expect(status.message).toBe(message);
    expect(JSON.stringify(status)).not.toContain("secret-token");
    expect((await instance.snapshot()).authenticated).toBe(false);
  });

  it("says plainly when Kimi is missing on the server", async () => {
    const missing = await KimiAgentDriver.create({
      instanceId: "kimi-missing", displayName: "Kimi", enabled: true,
      config: KimiAgentDriver.decodeConfig({ cli: join(home, "no-such-kimi") }),
      environment: { HOME: home, TAKO_DEVICE_AUTH_FIXTURE: "1" },
    });
    instances.push(missing);
    await expect(missing.startAuthentication!()).rejects.toThrow("Kimi is not installed on this server.");
  });
});
