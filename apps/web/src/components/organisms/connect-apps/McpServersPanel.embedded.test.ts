// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const fixture = vi.hoisted(() => ({ servers: [] as unknown[], signIn: {} as object }));
vi.mock("@/state/store", () => ({
  api: async (path: string) => (path.endsWith("/sign-in") ? { auth: fixture.signIn } : { servers: fixture.servers, own: [] }),
  useStore: () => ({ state: { config: null }, dispatch: () => {} }),
}));
import { HOSTED_MCP_APPS } from "@/lib/hosted-mcp-apps";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { McpServersPanel } from "./McpServersPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const unmounts: Array<() => void> = [];
async function render({ cards = false, hideHosted = false } = {}): Promise<HTMLElement> {
  forgetAnswers();
  const host = document.body.appendChild(document.createElement("div")), root = createRoot(host);
  unmounts.push(() => root.unmount());
  const hostedCards = cards ? { shown: () => true } : undefined;
  const Shown = () => McpServersPanel({ hideHosted, hostedCards });
  await act(async () => { root.render(createElement(Shown)); });
  await act(async () => { await vi.waitFor(() => expect(host.querySelector("[aria-busy=true], [data-app-tile] button:disabled")).toBeNull()); });
  return host;
}

beforeEach(() => {
  vi.stubGlobal("open", () => ({}));
  fixture.servers = [
    { name: "notes", command: "npx", args: ["-y", "notes-mcp"], envKeys: [], enabled: true },
    { name: "docs", type: "http", url: "https://mcp.example.com/mcp", headerKeys: [], enabled: false },
  ];
});
afterEach(() => {
  act(() => { for (const unmount of unmounts.splice(0)) unmount(); });
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("Your MCP servers inside the Apps pop-up", () => {
  it("says which computer a server of another computer's runs on, and offers no sign-in to it here", async () => {
    const oauth = { clientId: "c", scopes: [], clientSecretConfigured: false, redirectUri: "http://127.0.0.1:1/cb" };
    fixture.servers = [{ name: "notes", type: "http", url: "http://127.0.0.1:9/mcp", headerKeys: [], enabled: true, oauth, runsOn: { environmentId: "env-1", label: "Milind's MacBook" } }];
    const html = (await render()).textContent;
    expect(html).toContain("Runs on Milind's MacBook, so it isn't started here.");
    expect(html).not.toContain("Sign in");
    fixture.servers = [{ name: "docs", type: "http", url: "https://mcp.example.com/mcp", headerKeys: [], enabled: true, oauth }];
    expect((await render()).textContent).toContain("Sign in");
  });

  it("explains Whop's admin access on its card", async () => {
    fixture.servers = [];
    expect((await render({ cards: true })).textContent).toContain("admin access across businesses");
  });

  it.each(HOSTED_MCP_APPS)("recognizes an existing $label URL under any name and offers to disconnect it", async (app) => {
    fixture.servers = [{ name: "business", type: "http", url: app.url, headerKeys: [], enabled: true, auth: "signed-in" }];
    const html = (await render()).innerHTML;
    expect(html).toContain(`data-hosted-server="${app.id}"`);
    expect(html).toContain(`Disconnect ${app.label}`);
  });

  it.each(HOSTED_MCP_APPS)("does not brand an unrelated endpoint just because its name is $id", async (app) => {
    fixture.servers = [{ name: app.id, type: "http", url: "https://unrelated.example/mcp", headerKeys: [], enabled: false }];
    const html = (await render()).innerHTML;
    expect(html).not.toContain("data-hosted-server");
    expect(html).not.toContain(`Connect ${app.label}`);
  });

  it("hides every hosted app's server from the All list, and shows them again under MCP", async () => {
    fixture.servers = [
      ...HOSTED_MCP_APPS.map((app) => ({ name: app.id, type: "http", url: app.url, headerKeys: [], enabled: true, auth: "signed-in" })),
      { name: "docs", type: "http", url: "https://mcp.example.com/mcp", headerKeys: [], enabled: false },
    ];
    const listed = (await render()).innerHTML;
    expect(listed).toContain('aria-label="Edit docs"');
    for (const app of HOSTED_MCP_APPS) expect(listed).toContain(`data-hosted-server="${app.id}"`);
    const hidden = (await render({ hideHosted: true })).innerHTML;
    expect(hidden).toContain('aria-label="Edit docs"');
    expect(hidden).not.toContain("data-hosted-server");
  });

  it.each([true, false])("shows the paste step openly only when the browser cannot come back (pasteBack %s)", async (pasteBack) => {
    fixture.servers = [{ name: "whop", type: "http", url: "https://mcp.whop.com/mcp", headerKeys: [], enabled: true, auth: "needs-sign-in" }];
    fixture.signIn = { phase: "waiting", flowId: "00000000-0000-4000-8000-000000000000", authorizationUrl: "https://whop.example/authorize", ...(pasteBack ? { pasteBack } : {}) };
    for (const cards of [true, false]) {
      const host = await render({ cards });
      const connect = [...host.querySelectorAll("button")].find((one) => /^Connect( Whop)?$/.test(one.getAttribute("aria-label") ?? one.textContent ?? "") || one.textContent?.endsWith("Connect Whop"))!;
      await act(async () => connect.click());
      expect(host.querySelector("#mcp-callback-whop")).not.toBeNull();
      const openly = "your browser shows a page that can't load. Copy that page's full address and paste it here.";
      expect(host.textContent!.includes(openly)).toBe(pasteBack);
      expect([...host.querySelectorAll("button[aria-expanded=false]")].map((one) => one.textContent?.trim())).toEqual(pasteBack ? [] : ["Signing in from another computer?"]);
    }
  });
});
