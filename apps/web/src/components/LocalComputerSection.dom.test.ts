// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

const local = vi.hoisted(() => ({ openPlaceSetup: vi.fn() }));
vi.mock("@/lib/place-setup", () => ({ openPlaceSetup: local.openPlaceSetup }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ ready: true, capabilities: { host: { platform: "darwin" }, localComputer: { available: true } } }) }));

vi.mock("@/state/store", async importOriginal => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: original.initialState, dispatch: vi.fn() }) };
});

const { LocalComputerSection } = await import("./LocalComputerSection");

afterEach(() => {
  delete window.duskDesktop;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("loads only the VPS inventory, never a Private desktop's, and offers the existing VPS setup flow", async () => {
  vi.useFakeTimers();
  window.duskDesktop = { localControl: { retry: vi.fn() } } as any;
  const paths: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    paths.push(path);
    if (path === "/api/local-computer") return new Response(JSON.stringify({
      mode: "shared", container: "missing", ready: false, commands: {},
    }));
    if (path === "/api/computers/vps") return new Response(JSON.stringify({
      configured: false, available: false, instances: [], vpsAliases: [], problem: null,
    }));
    throw new Error(`Unexpected fixture request: ${path}`);
  }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(createElement(LocalComputerSection)); });
    expect(paths.sort()).toEqual(["/.well-known/duskbot/environment", "/.well-known/openmausbot/environment", "/api/computer/egress", "/api/computers", "/api/computers/vps"]);
    expect(container.textContent).toContain("Add your own server");
    expect(local.openPlaceSetup).not.toHaveBeenCalled();
    expect(container.textContent).not.toMatch(/\x42oat|credit|cloud desktop/i);
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(paths).not.toContain("/api/local-computer");
    expect(paths.some(path => path.includes("/boxes"))).toBe(false);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("names each added computer in the list of bot desktops as the person named it", async () => {
  const boxes = [{ alias: "dusk-computer-0a1b2c3d4e5f", name: "Studio box" }, { alias: "dusk-computer-5f4e3d2c1b0a", name: "Attic server" }];
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    if (path === "/api/computers") return new Response(JSON.stringify({ computers: boxes.map((box) => ({ ...box, id: box.alias, kind: "ssh", address: "u@box.example.test" })) }));
    if (path === "/api/computers/vps") return new Response(JSON.stringify({
      configured: true, available: true, vpsAliases: [...boxes.map((box) => box.alias), "own-ssh-host"], problem: null,
      instances: [{ name: "duskbot-aaaaaaaaaaaa", state: "running", vpsAlias: boxes[1]!.alias, ownerBotId: "heron", ownerName: "Heron", orphaned: false, inUse: false }],
    }));
    throw new Error(`Unexpected fixture request: ${path}`);
  }));
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    await act(async () => { root.render(createElement(LocalComputerSection)); });
    expect(container.textContent).toContain("Studio box, Attic server, own-ssh-host");
    expect(container.textContent!.match(/Attic server/g), "in the summary and on its desktop's row").toHaveLength(2);
    expect(container.textContent).not.toContain("dusk-computer-");
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});
