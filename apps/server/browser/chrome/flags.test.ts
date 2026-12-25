import { userInfo } from "node:os";
import { describe, expect, it } from "vite-plus/test";

import { gateChromeFlags } from "../egress/gate.ts";
import { chromeArgs, chromeEnv } from "./flags.ts";

describe("Chrome's command line", () => {
  const headless = chromeArgs({ userDataDir: "/tmp/print/browser", host: "desktop", platform: "darwin" });

  it("talks over the pipe and never opens a DevTools port or announces automation", () => {
    expect(headless[0]).toBe("--remote-debugging-pipe");
    expect(headless).toContain("--disable-blink-features=AutomationControlled");
    for (const never of ["--enable-automation", "--no-sandbox", "--hide-scrollbars", "--disable-gpu", "--disable-extensions", "--disable-popup-blocking", "--disable-background-networking", "--disable-renderer-backgrounding"]) {
      expect(headless).not.toContain(never);
    }
    expect(headless.some((arg) => arg.startsWith("--remote-debugging-port"))).toBe(false);
  });

  it("keeps containers off /dev/shm", () => {
    const container = chromeArgs({ userDataDir: "/p", host: "container", platform: "linux" });
    expect(container).toEqual(expect.arrayContaining(["--disable-dev-shm-usage", "--disk-cache-size=52428800", "--password-store=basic"]));
    expect(container).not.toContain("--use-mock-keychain");
  });

  it("goes only through Tako's own local gate, with the gate's own flags and WebRTC kept on it", () => {
    const gated = chromeArgs({ userDataDir: "/p", host: "desktop", platform: "darwin", egressPort: 41234 });
    expect(gated).toEqual(expect.arrayContaining(gateChromeFlags(41234, "darwin")));
    expect(gated).toEqual(expect.arrayContaining(["--proxy-server=socks5://127.0.0.1:41234", "--proxy-bypass-list=<-loopback>", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"]));
    expect(gated.filter((arg) => arg === "--use-mock-keychain")).toHaveLength(1);
    expect(() => chromeArgs({ userDataDir: "/p", host: "desktop", egressPort: 0 })).toThrow(/local gate/);
    expect(() => chromeArgs({ userDataDir: "/p", host: "desktop", egressPort: 1.5 })).toThrow(/local gate/);
  });

  it("turns the sandbox off only on an explicit opt-out", () => {
    expect(chromeArgs({ userDataDir: "/p", host: "container" })).not.toContain("--no-sandbox");
    expect(chromeArgs({ userDataDir: "/p", host: "container", sandbox: false })).toContain("--no-sandbox");
  });

  it("gives Chrome the account's real home, never the temporary HOME of the process that launches it", () => {
    const home = userInfo().homedir;
    expect(process.env.HOME).not.toBe(home);
    expect(chromeEnv({ ...process.env }).HOME).toBe(home);
    expect(chromeEnv({ HOME: "/tmp/fake-home", PATH: "/bin" })).toMatchObject({ HOME: home, PATH: "/bin" });
  });

  it("keeps macOS Chrome on the mock keychain", () => {
    expect(headless).toContain("--use-mock-keychain");
    expect(chromeArgs({ userDataDir: "/p", host: "desktop", platform: "linux" })).not.toContain("--use-mock-keychain");
  });
});
