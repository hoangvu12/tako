import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { BUILT_IN_BROWSER_SYSTEM_PROMPT, browserEngineStatus, clearBrowserSessionState, closeBrowserSession, runningBrowserSessionNames } from "../browser-engine.ts";
import { LOCAL_MODEL_BROWSER_PROMPT } from "../browser/prompt.ts";
import { browserEgress } from "../browser/egress/registry.ts";
import type { AppConfig } from "../config.ts";
import type { Store } from "../store.ts";
import { TurnResources, type TurnOwner } from "../turn-resources.ts";
import { relayAddressForAgentBrowser } from "../vps-local.ts";
import { createBrowserHost, type BrowserHostDeps } from "./browser.ts";

vi.mock("../browser-engine.ts", async (original) => {
  const actual = await original<typeof import("../browser-engine.ts")>();
  return {
    ...actual,
    browserEngineStatus: vi.fn(actual.browserEngineStatus),
    clearBrowserSessionState: vi.fn(async () => true),
    closeBrowserSession: vi.fn(async () => true),
    prepareBrowserSessionState: vi.fn(async () => {}),
    runningBrowserSessionNames: vi.fn(async () => []),
  };
});
vi.mock("../browser-processes.ts", async (original) => ({
  ...await original<typeof import("../browser-processes.ts")>(),
  orphanedBrowsers: vi.fn(async () => []),
}));

type Host = ReturnType<typeof createBrowserHost>;
const hosts: Host[] = [];
beforeEach(() => { vi.stubEnv("TAKO_AGENT_BROWSER_PATH", "/opt/agent-browser"); });
afterEach(async () => { vi.unstubAllEnvs(); await Promise.all(hosts.splice(0).map((host) => host.browserRuntime.closeAll())); });

const turn = { threadId: "thread-1", generation: "gen-1" };

function setup({ server = false, holder, bots: botIds = ["scout"], turnResources, boxChrome, generations }: {
  server?: boolean; holder?: (resource: string) => TurnOwner | undefined;
  bots?: string[];
  turnResources?: BrowserHostDeps["turnResources"]; boxChrome?: BrowserHostDeps["boxChrome"]; generations?: Map<string, string>;
} = {}) {
  const cfg = {
    features: { browser: true },
    browserProfiles: [{ id: "work", name: "Work", partitionId: "p-work" }],
  } as unknown as AppConfig;
  const bots = botIds.map((id) => ({ id, name: id, browser: true }));
  const minted: unknown[] = [];
  const host = createBrowserHost({
    cfg,
    store: () => ({ bots, bot: (id: string) => bots.find((bot) => bot.id === id), botByThread: () => bots[0] }) as unknown as Pick<Store, "bots" | "bot" | "botByThread">,
    turnResources: turnResources ?? { free: () => true, holder: holder ?? (() => undefined), onClaim: () => () => {}, onRelease: () => () => {} },
    activeInternalGenerationByThread: generations ?? new Map([turn.threadId, "side-chat"].map((threadId) => [threadId, turn.generation])),
    mintInternalCapability: (capability) => { minted.push(capability); return "capability-token"; },
    rememberSecret: () => {}, DESKTOP_MANAGED: !server,
    PORT: 4100,
    webAddresses: () => ({ ports: [], hosts: [] }),
    boxChrome,
  });
  hosts.push(host);
  return { cfg, host, minted, bots };
}

function withAgentBrowser() {
  let previousStatus: typeof browserEngineStatus | undefined;
  beforeEach(() => {
    previousStatus = vi.mocked(browserEngineStatus).getMockImplementation();
    vi.mocked(browserEngineStatus).mockReturnValue({ kind: "ready", binaryPath: "/fixture/agent-browser", version: "0.37.0", managed: true });
  });
  afterEach(() => { vi.mocked(browserEngineStatus).mockImplementation(previousStatus!); });
}

describe("the bots' browser host and the engine memory guard", () => {
  it("hands the guard the browsers each thread's turn starts or holds", () => {
    const told: unknown[] = [];
    const host = createBrowserHost({
      cfg: { features: { browser: true } } as unknown as AppConfig,
      store: () => ({ bots: [], bot: () => undefined, botByThread: () => undefined }) as unknown as Pick<Store, "bots" | "bot" | "botByThread">,
      turnResources: { free: () => true, holder: () => undefined, onClaim: () => () => {}, onRelease: () => () => {} },
      activeInternalGenerationByThread: new Map(),
      mintInternalCapability: () => "capability-token",
      rememberSecret: () => {}, DESKTOP_MANAGED: false,
      PORT: 4100,
      webAddresses: () => ({ ports: [], hosts: [] }),
      engineMemory: { useBrowsers: (browsers) => { told.push(browsers); } },
    });
    hosts.push(host);
    expect(told).toEqual([host.engineBrowsers]);
  });
});

describe("the bots' browser host", () => {
  withAgentBrowser();

  it("gives a bot's turn the browser MCP server over its own browser", async () => {
    const { host, minted } = setup();
    const browser = await host.browserIntegration("scout", undefined, turn);
    expect(browser).toMatchObject({ session: "bot-scout", spec: { command: "/fixture/agent-browser" } });
    expect(browser?.integration).toMatchObject({ command: process.execPath, env: { TAKO_HARNESS_URL: "http://127.0.0.1:4100" } });
    expect(minted).toEqual([expect.objectContaining({ botId: "scout", browserSession: "bot-scout", kind: "browser", ...turn })]);
    expect(host.usedBrowserSessions.get("bot-scout")).toEqual(browser?.spec);
  });

  it("gives a model on this computer or network the short browser guide", () => {
    const { host } = setup();
    expect(host.browserSystemPrompt({ localModel: true })).toBe(LOCAL_MODEL_BROWSER_PROMPT);
    expect(LOCAL_MODEL_BROWSER_PROMPT.length).toBeLessThan(1_600);
    expect(host.browserSystemPrompt()).toBe(BUILT_IN_BROWSER_SYSTEM_PROMPT);
    for (const kept of ["untrusted", "refs", "never repeat", "human_check true", "fill_login", "request_credential", "request_sign_in", "once"]) {
      expect(LOCAL_MODEL_BROWSER_PROMPT, kept).toContain(kept);
    }
  });

  it("offers the owner's local-sites switch on a self-hosted server", () => {
    const unavailable = { kind: "unavailable" as const, reason: "agent-browser is not installed" };
    {
      const { cfg, host } = setup({ server: true });
      cfg.browserEngine = { egress: { localNetwork: true, allow: ["10.0.0.5"] } };
      expect(host.engineSummary(unavailable).serverSites).toBe(true);
      expect(browserEgress.rules().localNetwork).toBe(true);
      expect(browserEgress.rules().allowed("10.0.0.5", 80)).toBe(true);
    }
    const desktop = setup();
    desktop.cfg.browserEngine = { egress: { allow: ["10.0.0.5"] } };
    expect(desktop.host.engineSummary(unavailable).serverSites).toBeUndefined();
    // The desktop's own default stays: its browsers reach the local network unless egress.localNetwork is false.
    expect(browserEgress.rules().localNetwork).toBe(true);
  });
});

describe("the browser on an assigned VPS computer", () => {
  withAgentBrowser();

  it("resolves both bots through one real shared-computer lease, retaining their own capability identities", async () => {
    const resources = new TurnResources();
    const second = { threadId: "thread-2", generation: "gen-2" };
    const generations = new Map([[turn.threadId, turn.generation], [second.threadId, second.generation]]);
    const resource = "computer:cloud:shared-fixture";
    const endpoint = "http://127.0.0.1:49222";
    const { host, minted } = setup({ bots: ["scout", "quill"], turnResources: resources, generations,
      boxChrome: async (_botId, owner) => {
        if (!owner || !resources.claim(resource, owner)) throw new Error("The assigned computer is in use.");
        return endpoint;
      },
    });
    const first = await host.browserIntegration("scout", undefined, turn);
    expect(first?.spec.env.AGENT_BROWSER_CDP).toBe(relayAddressForAgentBrowser(endpoint));
    expect((await host.browserIntegration("scout", undefined, turn))?.spec.env.AGENT_BROWSER_CDP).toBe(relayAddressForAgentBrowser(endpoint));
    expect(resources.holder(resource)).toEqual(turn);
    await expect(host.browserIntegration("quill", undefined, second)).rejects.toThrow("computer is in use");
    expect(minted).toHaveLength(2);
    resources.release(turn);
    const next = await host.browserIntegration("quill", undefined, second);
    expect(next?.spec.env.AGENT_BROWSER_CDP).toBe(relayAddressForAgentBrowser(endpoint));
    expect(next?.session).not.toBe(first?.session);
    expect(resources.holder(resource)).toEqual(second);
    expect(minted).toEqual([
      expect.objectContaining({ botId: "scout", ...turn }), expect.objectContaining({ botId: "scout", ...turn }),
      expect.objectContaining({ botId: "quill", ...second }),
    ]);
  });

  it("does not go on in the earlier computer's browser when closing it fails, and closes it at the next try", async () => {
    let endpoint = "http://127.0.0.1:49222";
    const { host } = setup({ boxChrome: async () => endpoint });
    await host.browserIntegration("scout", undefined, turn);
    endpoint = "http://127.0.0.1:49333";
    vi.mocked(closeBrowserSession).mockResolvedValueOnce(false).mockResolvedValueOnce(false);
    for (let attempt = 0; attempt < 2; attempt++) await expect(host.browserIntegration("scout", undefined, turn)).rejects.toThrow("still connected to this bot's earlier computer");
    expect((await host.browserIntegration("scout", undefined, turn))?.spec.env.AGENT_BROWSER_CDP).toBe(relayAddressForAgentBrowser(endpoint));
  });

  it("does not use a browser left from before a restart that will not close", async () => {
    const { host } = setup({ boxChrome: async () => "http://127.0.0.1:49222" });
    vi.mocked(closeBrowserSession).mockResolvedValueOnce(false);
    await expect(host.browserIntegration("scout", undefined, turn)).rejects.toThrow("still connected to this bot's earlier computer");
    expect((await host.browserIntegration("scout", undefined, turn))?.spec.env.AGENT_BROWSER_CDP).toBe(relayAddressForAgentBrowser("http://127.0.0.1:49222"));
  });

  it("knows which computer the browser is on after two changes at once, the first of which failed", async () => {
    let endpoint = "http://127.0.0.1:49222";
    const { host } = setup({ boxChrome: async () => endpoint });
    await host.browserIntegration("scout", undefined, turn);
    let firstCloses: ((closed: boolean) => void) | undefined;
    vi.mocked(closeBrowserSession).mockImplementationOnce(() => new Promise((resolve) => { firstCloses = resolve; }));
    endpoint = "http://127.0.0.1:49333";
    const first = host.browserIntegration("scout", undefined, turn).then(() => "went on", () => "refused");
    await vi.waitFor(() => expect(firstCloses).toBeDefined());
    endpoint = "http://127.0.0.1:49444";
    const second = host.browserIntegration("scout", undefined, turn);
    await new Promise((resolve) => setImmediate(resolve));
    firstCloses!(false);
    expect(await first).toBe("refused");
    await second;
    endpoint = "http://127.0.0.1:49222";
    vi.mocked(closeBrowserSession).mockResolvedValueOnce(false);
    await expect(host.browserIntegration("scout", undefined, turn)).rejects.toThrow("still connected to this bot's earlier computer");
  });

  it("prepares no browser or capability while the person owns the shared computer", async () => {
    const resources = new TurnResources();
    const resource = "computer:cloud:shared-fixture";
    const person = { threadId: "person-control", generation: "person-control-1" };
    expect(resources.claim(resource, person)).toBe(true);
    const { host, minted } = setup({ turnResources: resources, boxChrome: async (_botId, owner) => {
      if (!owner || !resources.claim(resource, owner)) throw new Error("The person is controlling this computer.");
      return "http://127.0.0.1:49222";
    } });
    await expect(host.browserIntegration("scout", undefined, turn)).rejects.toThrow("person is controlling");
    expect(host.usedBrowserSessions.size).toBe(0);
    expect(minted).toEqual([]);
    expect(resources.holder(resource)).toEqual(person);
  });

  it("propagates unavailable assigned-computer errors, while an intentional no-box selection keeps the Mac fallback", async () => {
    const unavailable = setup({ boxChrome: async () => { throw new Error("The assigned VPS computer is unavailable."); } });
    await expect(unavailable.host.browserIntegration("scout", undefined, turn)).rejects.toThrow("VPS computer is unavailable");
    expect(unavailable.host.usedBrowserSessions.size).toBe(0);
    expect(unavailable.minted).toEqual([]);
    const fallback = setup({ boxChrome: async () => null });
    expect((await fallback.host.browserIntegration("scout", undefined, turn))?.spec.env.AGENT_BROWSER_CDP).toBeUndefined();
  });

  it("omits structured browsing on a selected VPS image without CDP instead of using a host browser", async () => {
    const { host, minted } = setup({ boxChrome: async () => false });
    expect(await host.browserIntegration("scout", undefined, turn)).toBeNull();
    expect(await host.currentBrowserSpec("scout", undefined)).toBeNull();
    expect(host.usedBrowserSessions.size).toBe(0);
    expect(minted).toEqual([]);
  });

  it.each(["generation", "profile", "off", "deleted"])("rejects a stale %s while resolving the assigned browser", async (change) => {
    let finish!: (url: string) => void;
    const pending = new Promise<string>((resolve) => { finish = resolve; });
    const generations = new Map([[turn.threadId, turn.generation]]);
    const { host, minted, bots } = setup({ generations, boxChrome: async () => pending });
    const connecting = host.browserIntegration("scout", undefined, turn);
    if (change === "generation") generations.set(turn.threadId, "replacement");
    if (change === "profile") (bots[0] as { browserProfile?: string }).browserProfile = "work";
    if (change === "off") (bots[0] as { computer?: string }).computer = "off";
    if (change === "deleted") bots.splice(0);
    finish("http://127.0.0.1:49222");
    await expect(connecting).rejects.toThrow("Browser access changed");
    expect(host.usedBrowserSessions.size).toBe(0);
    expect(minted).toEqual([]);
  });

  it("does not reuse an obsolete VPS CDP endpoint once the VPS is gone", async () => {
    let endpoint: string | null = "http://127.0.0.1:49222";
    const { host } = setup({ boxChrome: async () => endpoint });
    const remote = await host.browserIntegration("scout", "work", turn);
    expect(remote?.spec.env.AGENT_BROWSER_CDP).toBe(relayAddressForAgentBrowser(endpoint));
    endpoint = null;
    const fallback = await host.currentBrowserSpec("scout", "work");
    expect(fallback?.spec.env.AGENT_BROWSER_CDP).toBeUndefined();
  });
});

describe("what the memory guard sees of a bot's browser", () => {
  it("counts a browser a bot's turn may start, but not one it can't use", () => {
    const { host, bots } = setup({ server: true });
    const bot = bots[0] as { browser: boolean; browserProfile?: string };
    expect(host.engineBrowsers.starts("thread-1")).toBe(true);
    bot.browser = false;
    expect(host.engineBrowsers.starts("thread-1")).toBe(false);
  });

  it("counts a temporary browser before its first call without making its session", () => {
    const { host, bots } = setup({ server: true });
    (bots[0] as { browserProfile?: string }).browserProfile = "guest";
    expect(host.engineBrowsers.starts("thread-1")).toBe(true);
    expect(host.temporaryBrowserSessions.size).toBe(0);
  });

  it("closes nothing for a stopped turn whose bot's browser is not running", async () => {
    const { host } = setup({ server: true });
    await host.browserIntegration("scout", undefined, turn);
    vi.mocked(closeBrowserSession).mockClear();
    host.engineBrowsers.stopped("thread-1");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(closeBrowserSession).not.toHaveBeenCalled();
  });
});

describe("a deleted bot's browser", () => {
  const PATH_ENGINE = "/usr/local/bin/agent-browser";
  const MANAGED_ENGINE = "/data/.tako/tools/agent-browser";
  const folders: string[] = [];
  afterEach(() => {
    vi.unstubAllEnvs();
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });
  /** agent-browser on PATH, as the Cloud image installs it; with `managed`, also the one Tako installed. */
  function engines({ managed = false }: { managed?: boolean } = {}) {
    vi.mocked(browserEngineStatus).mockImplementation((options) => (options?.managedOnly && !managed
      ? { kind: "unavailable", reason: "not installed", installable: true }
      : { kind: "ready", binaryPath: options?.managedOnly ? MANAGED_ENGINE : PATH_ENGINE, version: "0.37.0", managed: options?.managedOnly === true }));
    vi.mocked(clearBrowserSessionState).mockClear().mockResolvedValue(true);
    vi.mocked(closeBrowserSession).mockClear().mockResolvedValue(true);
  }
  function daemons(sessions: string[]) {
    const folder = mkdtempSync(join(tmpdir(), "tako-host-sweep-"));
    folders.push(folder);
    mkdirSync(join(folder, "agent-browser"));
    for (const session of sessions) writeFileSync(join(folder, "agent-browser", `${session}.pid`), "0");
    vi.stubEnv("XDG_RUNTIME_DIR", folder);
    vi.mocked(runningBrowserSessionNames).mockResolvedValue(sessions);
  }
  const deleted = { type: "tako:browser-bot-deleted" as const, requestId: "00000000-0000-4000-8000-000000000000", botId: "gone" };
  const closed = () => vi.mocked(closeBrowserSession).mock.calls.map(([binary, env]) => `${binary} ${env.AGENT_BROWSER_SESSION}`);

  it("elsewhere, is erased only with the agent-browser Tako installed, and otherwise just closed", async () => {
    engines();
    const { host } = setup();
    expect(await host.eraseDeletedBrowser(deleted)).toBe(true);
    expect(clearBrowserSessionState).not.toHaveBeenCalled();
    expect(closed()).toEqual([`${PATH_ENGINE} bot-gone`]);
    engines({ managed: true });
    expect(await host.eraseDeletedBrowser(deleted)).toBe(true);
    expect(vi.mocked(clearBrowserSessionState).mock.calls.map(([binary, session]) => `${binary} ${session}`)).toEqual([`${MANAGED_ENGINE} bot-gone`]);
  });

  it("is left to the deletion, as anything else under the same HOME", async () => {
    engines();
    daemons(["bot-gone", "default"]);
    const { host } = setup();
    host.browserSweep.start();
    await vi.waitFor(() => expect(runningBrowserSessionNames).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(closed()).toEqual([]);
    await host.browserSweep.closeAll();
  });
});

describe("one browser per bot", () => {
  withAgentBrowser();

  it("is the same browser in every conversation of the bot, for its own profile, a shared one and a temporary one", async () => {
    const { host } = setup();
    const side = { threadId: "side-chat", generation: "gen-1" };
    for (const [profile, session] of [[undefined, "bot-scout"], ["work", "p-work"]] as const) {
      expect((await host.browserIntegration("scout", profile, turn))?.session).toBe(session);
      expect((await host.browserIntegration("scout", profile, side))?.session).toBe(session);
    }
    expect(host.browserSessionsOf("scout", undefined)).toEqual(["bot-scout"]);
    expect(host.browserSessionsOf("scout", "work")).toEqual(["p-work"]);
    const temporary = await host.browserIntegration("scout", "guest", turn);
    expect(await host.browserIntegration("scout", "guest", side)).toMatchObject({ session: temporary!.session });
    expect(host.browserSessionsOf("scout", "guest")).toEqual([temporary!.session]);
    await host.forgetTemporaryBrowser("scout");
    expect(host.browserSessionsOf("scout", "guest")).toEqual([]);
  });
});
