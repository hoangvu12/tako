// A bot's browser keeps its sign-ins (x.com included) across turns and app restarts: the same bot always lands on the same
// profile folder, which nothing erases; only a chosen temporary browser is thrown away.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { agentBrowserIntegration, browserProfileDirectory, browserSessionId, isTemporaryBrowserSession } from "../browser-engine.ts";
import { removeTempDir } from "../testing/cleanup.ts";

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(removeTempDir)); });
const dataDir = () => { const dir = mkdtempSync(join(tmpdir(), "dusk-profile-stable-")); roots.push(dir); return dir; };

describe("a bot's browser profile", () => {
  it("is the same kept folder with saved cookies on every turn", () => {
    const dir = dataDir();
    const session = browserSessionId("bot1", "", dir);
    expect(session).toBe("bot-bot1");
    expect(browserSessionId("bot1", "", dir)).toBe(session);
    expect(isTemporaryBrowserSession(session, dir)).toBe(false);
    const spec = agentBrowserIntegration({ binaryPath: "agent-browser", session, encryptionKey: "k", persistent: true, dataDir: dir, env: {} });
    expect(spec.env.AGENT_BROWSER_PROFILE).toBe(browserProfileDirectory(session, dir));
    expect(spec.env.AGENT_BROWSER_RESTORE_SAVE).toBe("auto");
    const guest = agentBrowserIntegration({ binaryPath: "agent-browser", session: browserSessionId("bot1", "guest", dir), encryptionKey: "k", persistent: false, dataDir: dir, env: {} });
    expect(guest.env.AGENT_BROWSER_PROFILE).toBeUndefined();
    expect(guest.env.AGENT_BROWSER_RESTORE_SAVE).toBe("never");
  });
});
