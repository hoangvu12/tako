import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vite-plus/test";

import { resolveAgentBrowserBinary } from "../../apps/server/browser-engine.ts";
import { connectCdp } from "../../apps/server/browser-sites.ts";
import { IdentitySidecars, startIdentitySidecar } from "../../apps/server/browser/chrome/sidecar.ts";
import { removeTempDir } from "../../apps/server/testing/cleanup.ts";
import { verifyBrowserIdentity } from "../verify-browser-identity.ts";
import { expectedUserAgent } from "./browser-identity-probe.ts";
import { UI_TOOLS_DIR } from "./control-tako-ui.ts";
import { realBrowser } from "./real-browser.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));
if (!enabled) console.log(`skipping browser identity e2e: no agent-browser binary resolves (looked in ${UI_TOOLS_DIR}, TAKO_AGENT_BROWSER_PATH and PATH); set TAKO_UI_E2E=1 to install the pinned release`);
const out = mkdtempSync(join(tmpdir(), "tako-identity-e2e-"));
afterAll(async () => { await removeTempDir(out); });

/** The real connection, with a page's or a frame's override answered late, as on a busy machine. */
const slowOverride = (lateMs: number): typeof connectCdp => async (url, timeoutMs, listeners = {}) => {
  const types = new Map<string, string>();
  const cdp = await connectCdp(url, timeoutMs, { ...listeners, event(message) {
    if (message.method === "Target.attachedToTarget") {
      const { sessionId, targetInfo } = (message.params ?? {}) as { sessionId?: string; targetInfo?: { type?: string } };
      if (sessionId) types.set(sessionId, targetInfo?.type ?? "");
    }
    listeners.event?.(message);
  } });
  return {
    send: async (method, params, sessionId) => {
      if (method === "Emulation.setUserAgentOverride" && sessionId && ["page", "iframe"].includes(types.get(sessionId) ?? "")) await new Promise((resolve) => setTimeout(resolve, lateMs));
      return cdp.send(method, params, sessionId);
    },
    close: () => cdp.close(),
  };
};

describe.skipIf(!enabled)("a bot's browser on a real Chrome", () => {
  it("opens a page 1280x720 inside whose user agent is Chrome's own, byte for byte, with the same complete client hints in the page, a worker, a service worker and a cross-site frame", async () => {
    const { engine, chrome } = await realBrowser(out);
    const { readout } = await verifyBrowserIdentity({ engine, chrome, out, sessionPrefix: "tako-id-e2e" });
    const failed = readout.checks.filter((check) => !check.pass).map((check) => `${check.check}: ${check.detail}`);
    expect(failed).toEqual([]);
    const page = readout.reports.page!;
    const major = String(page.high?.uaFullVersion).split(".")[0]!;
    expect(page.ua).toBe(expectedUserAgent(major));
    expect(page.inner).toEqual([1280, 720]);
    for (const place of [readout.reports.worker, readout.reports.serviceworker, readout.reports.frame]) {
      expect(place?.ua).toBe(page.ua);
      expect(place?.high).toEqual(page.high);
    }
    expect(readout.reports.headers.document?.["user-agent"]).toBe(page.ua);
    expect(readout.reports.headers.document?.["sec-ch-ua"]).not.toMatch(/Headless/u);
  }, 240_000);

  it("gives the first page the same complete client hints when the identity is slow to land", async () => {
    const { engine, chrome } = await realBrowser(out);
    const sidecars = new IdentitySidecars({ start: (url, identity, _connect, options) => startIdentitySidecar(url, identity, slowOverride(600), options) });
    const { readout } = await verifyBrowserIdentity({ engine, chrome, out, sessionPrefix: "tako-id-slow", sidecars });
    expect(readout.checks.filter((check) => !check.pass).map((check) => `${check.check}: ${check.detail}`)).toEqual([]);
  }, 240_000);
});
