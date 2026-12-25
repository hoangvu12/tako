import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { loginPlace } from "../../../packages/shared/logins.ts";
import { fillLogin } from "../login-fill.ts";
import { fakeAgentBrowser } from "../testing/fake-agent-browser.ts";
import { loginInput } from "./browser.ts";

const PASSWORD = "fake-S3cret!pass";

it.skipIf(process.platform === "win32")("empties a login it left on a page after another tab came to the front, and leaves what stands in that tab", async () => {
  const home = mkdtempSync(join(tmpdir(), "tako-login-tabs-"));
  const browser = await fakeAgentBrowser("https://example.com/login");
  try {
    const env = { HOME: home, AGENT_BROWSER_SESSION: "s" };
    const outcome = await fillLogin({
      submit: false, available: async () => [],
      candidates: async () => [{ ...loginPlace("example.com", [], false), id: "l1", username: "alice", source: "settings", secrets: async () => ({ password: PASSWORD, totp: null }) }],
    }, { ...loginInput("s", { command: browser.binaryPath, env }, env), remember: () => {} });
    expect(browser.page.field("#password").value).toBe(PASSWORD);
    const second = browser.openTab("https://example.org/login");
    second.field("#password").value = "typed there";
    await outcome.held!.clear!();
    expect([browser.page, second].map((tab) => tab.field("#password").value)).toEqual(["", "typed there"]);
  } finally {
    await browser.close();
    rmSync(home, { recursive: true, force: true });
  }
}, 60_000);
