import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { fillLogin } from "../login-fill.ts";
import { hostTimeout } from "../testing/host-timeout.ts";
import { FixtureServer } from "./cdp/testing/fixtures.ts";
import { CHROME } from "./cdp/testing/real-chrome.ts";
import { startService, type RealService } from "./testing/real-service.ts";

const LOGIN = { username: "ada@example.test", password: "fake-Own!chrome-51b7" };
const target = { session: "fill-login", key: "bot:fill-login" };

describe.skipIf(!CHROME)("fill_login in the bot's own Chrome", () => {
  let site: FixtureServer;
  let real: RealService;

  beforeAll(async () => {
    site = await FixtureServer.start();
    site.page("/name", `<!doctype html><title>Name</title><form action="/password"><input name="username" autocomplete="username"><button>Next</button></form>`);
    site.page("/password", `<!doctype html><title>Password</title><form method="post" action="/session"><input name="password" type="password"><button>Sign in</button></form>`);
    site.route("/session", () => ({ status: 303, body: "", headers: { location: "/account" } }));
    site.page("/account", "<!doctype html><title>Your account</title><h1>Signed in</h1>");
    real = await startService();
  }, hostTimeout(240_000));
  afterAll(async () => {
    await real?.close();
    await site?.close();
  });

  const fill = (submit: boolean) => real.service.withSecretInput(target, () => fillLogin({
    submit, available: async () => [],
    candidates: async () => [{ id: "l1", site: "127.0.0.1", hosts: ["127.0.0.1"], exactHost: true, username: LOGIN.username, source: "card", secrets: async () => ({ password: LOGIN.password, totp: null }) }],
  }, { ...real.service.loginDeps(target), remember: () => {} }));

  it.each(["/name", "/name#form"])("signs in over two pages from %s, and a script the bot left there reads nothing of it", async (path) => {
    await real.call(target, "agent_browser_open", { url: site.url(path) });
    const listen = `addEventListener("input", (event) => { localStorage.caught = event.target.value; }, true); localStorage.caught = ""; "listening"`;
    expect((await real.call(target, "agent_browser_eval", { expression: listen })).isError).toBeFalsy();
    await real.call(target, "agent_browser_fill", { selector: "[name=username]", text: "seen" });
    expect(await real.read(target, "localStorage.caught")).toBe("seen");
    expect(await fill(true)).toMatchObject({ ok: true, filled: ["username", "password"], text: expect.stringContaining("/account") });
    expect(await real.read(target, "localStorage.caught")).toBe("seen");
  }, hostTimeout(90_000));

  it("shows no picture of a filled password, to the bot or in the live view, until it is sent", async () => {
    await real.call(target, "agent_browser_open", { url: site.url("/password") });
    let frames = 0;
    const viewer = await real.service.attachViewer(target, { owner: "phone", canOperate: true, maxWidth: 800, maxHeight: 600 }, (output) => {
      if (output.type !== "frame") return;
      frames++;
      output.ack();
    });
    await expect.poll(() => frames, { timeout: 10_000 }).toBeGreaterThan(0);
    expect(await fill(false)).toMatchObject({ ok: true, filled: ["password"] });
    const before = frames;
    for (const [tool, args] of [["agent_browser_screenshot", {}], ["agent_browser_snapshot", { includeImage: true }]] as const) {
      expect(await real.call(target, tool, args), tool).toMatchObject({ isError: true, content: [{ type: "text", text: expect.stringMatching(/^A filled password or one-time code stands on this page/u) }] });
    }
    await expect(real.service.previewFrame(target.session)).rejects.toThrow("a filled secret is on the page");
    await new Promise((resolve) => { setTimeout(resolve, 2_000); });
    expect(frames).toBe(before);
    await real.call(target, "agent_browser_press", { key: "Enter" });
    expect(real.text(await real.call(target, "agent_browser_screenshot"))).toContain("[image]");
    await expect.poll(() => frames, { timeout: 10_000 }).toBeGreaterThan(before);
    await viewer.close();
  }, hostTimeout(90_000));
});
