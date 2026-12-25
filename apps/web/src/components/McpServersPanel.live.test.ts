// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const listing = [{ name: "notes", command: "npx", args: [], envKeys: [], enabled: true }];
const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", () => ({
  api,
  useStore: () => ({ state: { config: null }, dispatch: vi.fn() }),
}));
vi.mock("./ConfirmDialog", () => ({ askConfirm: async () => true }));
import { publishLiveFrame } from "@/lib/live-events";
import { McpServersPanel } from "./McpServersPanel";

let root: Root;
let host: HTMLElement;
const button = (label: RegExp) => [...host.querySelectorAll("button")].find((candidate) => label.test(candidate.getAttribute("aria-label") ?? ""))!;
const flush = () => act(async () => { await Promise.resolve(); });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.mockReset();
  api.mockImplementation(async () => ({ servers: listing }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(McpServersPanel)); });
  await flush();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("lists the servers again, without disabling anything, when one is added, changed or removed elsewhere", async () => {
  expect(api).toHaveBeenCalledTimes(1);
  publishLiveFrame({ kind: "sections", sections: [] });
  expect(api).toHaveBeenCalledTimes(1);
  let answer!: (value: unknown) => void;
  api.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  publishLiveFrame({ kind: "mcp.changed" });
  expect(api).toHaveBeenCalledTimes(2);
  expect(api).toHaveBeenLastCalledWith("/api/mcp/servers");
  await flush();
  expect(button(/edit.*notes/i).disabled).toBe(false);
  await act(async () => { answer({ servers: [{ ...listing[0], name: "docs" }] }); });
  expect(host.textContent).toContain("docs");
  expect(button(/edit.*docs/i).disabled).toBe(false);
});

it("leaves a panel's own step alone when a change arrives in the middle of it", async () => {
  let finish!: (value: unknown) => void;
  api.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await act(async () => { button(/remove.*notes/i).click(); });
  expect(api).toHaveBeenCalledTimes(2);
  expect(button(/edit.*notes/i).disabled).toBe(true);
  publishLiveFrame({ kind: "mcp.changed" });
  await flush();
  expect(api).toHaveBeenCalledTimes(2);
  expect(button(/edit.*notes/i).disabled).toBe(true);
  await act(async () => { finish({ servers: [] }); });
  expect(host.textContent).not.toContain("notes");
});

it("shows the servers of the person's AI apps with where they come from, and signs in to one without testing or adding it", async () => {
  let signedIn = false;
  const own = () => [
    { name: "files", source: "cursor", problem: "not-starting" },
    { name: "tracker", source: "claudeCode", ...(signedIn ? { signedIn: true } : { problem: "sign-in" }) },
  ];
  api.mockImplementation(async (path: string) => {
    if (path.endsWith("/sign-in")) { signedIn = true; return { auth: { phase: "succeeded", flowId: null, authorizationUrl: null } }; }
    if (path.endsWith("/sign-out")) signedIn = false;
    return { servers: [], own: own() };
  });
  publishLiveFrame({ kind: "mcp.changed" });
  await flush();
  expect(host.textContent).toContain("From Cursor. It doesn't start, so no bot gets it.");
  expect(host.textContent).toContain("From Claude Code");
  expect(host.textContent).not.toContain("No custom MCP servers yet");
  const named = (label: string) => [...host.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label);
  api.mockClear();
  await act(async () => { named("Sign in")!.click(); });
  await flush();
  expect(host.textContent).toContain("Signed in");
  expect(api.mock.calls.map(([path]) => path)).toEqual(["/api/mcp/servers/tracker/sign-in", "/api/mcp/servers"]);
  await act(async () => { named("Sign out")!.click(); });
  await flush();
  expect(host.textContent).toContain("Needs sign-in");
});

it("unlocks after a refresh that a switch was saved in the middle of", async () => {
  const withApps = [{ ...listing[0], apps: true, hasApps: true }];
  api.mockImplementation(async () => ({ servers: withApps }));
  publishLiveFrame({ kind: "mcp.changed" });
  await flush();
  let saved!: (value: unknown) => void, refreshed!: (value: unknown) => void;
  api.mockImplementationOnce(() => new Promise((resolve) => { saved = resolve; }));
  await act(async () => { host.querySelector<HTMLButtonElement>("[data-mcp-apps=notes] [role=switch]")!.click(); });
  api.mockImplementationOnce(() => new Promise((resolve) => { refreshed = resolve; }));
  await act(async () => { button(/refresh/i).click(); });
  expect(button(/edit.*notes/i).disabled).toBe(true);
  await act(async () => { saved({ servers: withApps }); });
  await act(async () => { refreshed({ servers: withApps }); });
  expect(button(/edit.*notes/i).disabled).toBe(false);
});
