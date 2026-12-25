import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vite-plus/test";

import { removeTempDir } from "../../testing/cleanup.ts";
import { CdpConnection } from "../cdp/connection.ts";
import type { CdpTransport } from "../cdp/transport.ts";
import { calibrateIdentity, identityFile, loadOrCalibrateIdentity, openOwnPage, type CalibratedIdentity } from "./calibrate.ts";
import { FIRST_START_MS } from "./launch.ts";

const folders: string[] = [];
afterAll(async () => { for (const folder of folders) await removeTempDir(folder); });

function folder(): string {
  const made = mkdtempSync(join(tmpdir(), "dusk-calibrate-test-"));
  folders.push(made);
  return made;
}

const READ: CalibratedIdentity = {
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36",
  userAgentMetadata: {
    brands: [{ brand: "Chromium", version: "153" }], fullVersionList: [{ brand: "Chromium", version: "153.0.8010.47" }], fullVersion: "153.0.8010.47",
    platform: "macOS", platformVersion: "26.3.1", architecture: "arm", model: "", mobile: false, bitness: "64", wow64: false, formFactors: ["Desktop"],
  },
  product: "Chrome/153.0.8010.47",
  fingerprint: "",
  calibratedAt: "2026-10-16T00:00:00.000Z",
};

type NavigationAnswer = "commits" | "stays blank" | "silence" | `net::${string}`;

/** One tab of a Chrome that answers each Page.navigate as told, in order. */
function tabThat(...answers: NavigationAnswer[]) {
  let hear = (_message: string) => {};
  const say = (message: object) => queueMicrotask(() => hear(JSON.stringify(message)));
  const chrome = { url: "about:blank", navigations: 0 };
  const transport: CdpTransport = {
    onMessage: (listener) => { hear = listener; },
    onClose: () => {},
    close: () => {},
    send: (text) => {
      const { id, params, sessionId } = JSON.parse(text) as { id: number; params: { url: string }; sessionId: string };
      const answer = answers[chrome.navigations++];
      if (answer === "silence") return;
      say({ id, sessionId, result: answer?.startsWith("net::") ? { errorText: answer } : {} });
      if (answer !== "commits") return;
      chrome.url = params.url;
      say({ method: "Page.frameNavigated", params: { frame: { url: params.url } }, sessionId });
    },
  };
  const connection = new CdpConnection(transport);
  hear(JSON.stringify({ method: "Target.attachedToTarget", params: { sessionId: "tab" } }));
  return { chrome, tab: connection.session("tab")! };
}

describe("opening a page of our own", () => {
  const url = "http://127.0.0.1:9/";

  it.each(["net::ERR_ABORTED", "silence"] as const)("opens it again when the first navigation meets %s", async (lost) => {
    const { chrome, tab } = tabThat(lost, "commits");
    await openOwnPage(tab, url, 200);
    expect(chrome).toEqual({ url, navigations: 2 });
  });

  it.each([
    ["silence", /Page.navigate got no answer/],
    ["net::ERR_ABORTED", /failed: net::ERR_ABORTED/],
  ] as const)("gives up when the second navigation meets %s too", async (lost, error) => {
    const { chrome, tab } = tabThat(lost, lost, "commits");
    await expect(openOwnPage(tab, url, 200)).rejects.toThrow(error);
    expect(chrome.navigations).toBe(2);
  });

  it.each([
    ["net::ERR_CONNECTION_REFUSED", /failed: net::ERR_CONNECTION_REFUSED/],
    ["stays blank", /Page.frameNavigated did not happen/],
  ] as const)("never repeats a navigation that meets %s", async (answer, error) => {
    const { chrome, tab } = tabThat(answer, "commits");
    await expect(openOwnPage(tab, url, 100)).rejects.toThrow(error);
    expect(chrome.navigations).toBe(1);
  });
});

describe("reading a Chrome's own identity", () => {
  it.skipIf(process.platform === "win32")("starts the binary headless over a pipe, off the keychain, on the account's real home, and says when it exits", async () => {
    const dir = folder();
    const chrome = join(dir, "chrome");
    writeFileSync(chrome, `#!/bin/sh\n{ printf '%s\\n' "$HOME" "$@"; echo ::end::; } >> '${dir}/runs'\nexit 3\n`, { mode: 0o755 });
    await expect(calibrateIdentity({ executablePath: chrome, host: "desktop", env: { PATH: "/usr/bin:/bin", HOME: "/tmp/not-a-home" }, tmpRoot: dir, handshakeTimeoutMs: 10_000 })).rejects.toThrow(/exited|closed its DevTools pipe/);
    const runs = readFileSync(join(dir, "runs"), "utf8").split("::end::\n").filter(Boolean).map((run) => run.split("\n").filter(Boolean));
    expect(runs.map(([home]) => home)).toEqual(runs.map(() => userInfo().homedir));
    const [launch, ...diagnosis] = runs;
    const args = launch!.slice(1);
    expect(args).toContain("--headless=new");
    expect(args).toContain(process.platform === "darwin" ? "--use-mock-keychain" : "--password-store=basic");
    expect(args).toContain("--remote-debugging-pipe");
    expect(args.filter((arg) => arg.startsWith("--remote-debugging-port"))).toEqual([]);
    expect(diagnosis.map((run) => run.slice(1))).toEqual(process.platform === "linux" ? [["--version"]] : []);
  });

  it.skipIf(process.platform === "win32")("gives the binary's first start, which a calibration always is, two minutes to answer", async () => {
    const dir = folder();
    const chrome = join(dir, "chrome");
    writeFileSync(chrome, "#!/bin/sh\nexec sleep 30\n", { mode: 0o755 });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const outcome = calibrateIdentity({ executablePath: chrome, host: "desktop", env: { PATH: "/usr/bin:/bin" }, tmpRoot: dir })
        .then(() => "read", (error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(FIRST_START_MS - 1_000);
      expect(await Promise.race([outcome, Promise.resolve("still waiting")])).toBe("still waiting");
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await outcome).toContain(`within ${FIRST_START_MS} ms`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads it once per binary, and again after the binary changed in place", async () => {
    const dir = folder();
    const app = join(dir, "Google Chrome.app", "Contents");
    mkdirSync(join(app, "MacOS"), { recursive: true });
    const chrome = join(app, "MacOS", "Google Chrome");
    writeFileSync(chrome, "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(app, "Info.plist"), "<plist>153</plist>");
    const calibrate = vi.fn(async () => ({ ...READ }));
    const options = { executablePath: chrome, host: "desktop" as const };
    expect((await loadOrCalibrateIdentity(dir, options, calibrate)).calibrated).toBe(true);
    expect((await loadOrCalibrateIdentity(dir, options, calibrate)).calibrated).toBe(false);
    expect(calibrate).toHaveBeenCalledOnce();
    const stored = JSON.parse(readFileSync(identityFile(dir, chrome), "utf8")) as CalibratedIdentity;
    expect(stored.product).toBe("Chrome/153.0.8010.47");
    writeFileSync(join(app, "Info.plist"), "<plist>154 with a longer version</plist>");
    expect((await loadOrCalibrateIdentity(dir, options, calibrate)).calibrated).toBe(true);
    expect(calibrate).toHaveBeenCalledTimes(2);
  });
});
