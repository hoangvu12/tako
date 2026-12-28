// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";

const { ComputersGroup } = await import("./ComputersSettings");

beforeEach(forgetAnswers);
afterEach(async () => {
  vi.unstubAllGlobals();
  await vi.waitFor(() => expect(document.querySelector("[role=alertdialog]")).toBeNull(), { timeout: 5_000 });
  document.body.innerHTML = "";
});

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

it("adds an SSH box that signs in with a token, sending the token as the secret and no user in the address", async () => {
  const posted: unknown[] = [];
  const added = { id: "abcdefabcdef", kind: "ssh", name: "Token box", address: "203.0.113.7:2222", alias: "tako-computer-abcdefabcdef" };
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/computers" && init?.method === "POST") {
      posted.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ computer: added }), { status: 201 });
    }
    if (path === "/api/computers") return new Response(JSON.stringify({ computers: posted.length ? [added] : [] }));
    if (path === "/api/computers/vps") return new Response(JSON.stringify({ configured: false, available: false, problem: null, instances: [] }));
    throw new Error(`Unexpected fixture request: ${path}`);
  }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(createElement(ComputersGroup)); });
    await act(async () => { (document.querySelector('[data-panel-action="add-computer"]') as HTMLElement).click(); });
    const dialog = () => document.querySelector('[data-panel-modal="add-computer"]')!;
    expect(dialog().querySelector("textarea")).not.toBeNull();

    const token = [...dialog().querySelectorAll("button")].find((button) => button.textContent === "Token")!;
    await act(async () => { token.click(); });
    expect(dialog().querySelector("textarea")).toBeNull();
    const [name, address, secret] = [...dialog().querySelectorAll<HTMLInputElement>('input:not([type="radio"])')];
    expect(secret!.type).toBe("password");
    expect(address!.placeholder).not.toContain("@");

    await act(async () => {
      typeInto(name!, "Token box");
      typeInto(address!, "203.0.113.7:2222");
      typeInto(secret!, "tok_0123456789abcdef");
    });
    const add = [...dialog().querySelectorAll("button")].find((button) => button.textContent === "Add")!;
    await act(async () => { add.click(); });
    expect(posted).toEqual([{ kind: "ssh", login: "token", name: "Token box", address: "203.0.113.7:2222", secret: "tok_0123456789abcdef" }]);
    await vi.waitFor(() => expect(container.textContent).toContain("Token box"));
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

const GARAGE = { id: "0a1b2c3d4e5f", kind: "ssh", name: "Garage box", address: "sam@203.0.113.7:22", alias: "tako-computer-0a1b2c3d4e5f" };
const desktop = (over: object) => ({ name: "tako-vps-aaaaaaaaaaaa", state: "running", vpsAlias: GARAGE.alias, ownerBotId: "b1", ownerName: "Nova", orphaned: false, inUse: false, ...over });

async function showDesktops(instances: object[], more: object = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const posted: { path: string; body: unknown }[] = [];
  let left = instances;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/computers") return new Response(JSON.stringify({ computers: [GARAGE] }));
    if (path === "/api/computers/vps") return new Response(JSON.stringify({ configured: true, available: true, problem: null, instances: left, ...more }));
    if (init?.method === "POST") {
      posted.push({ path, body: JSON.parse(String(init.body)) });
      if (path.endsWith("/remove")) left = [];
      return new Response("{}");
    }
    throw new Error(`Unexpected fixture request: ${path}`);
  }));
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ComputersGroup)); });
  const rows = () => [...container.querySelectorAll<HTMLElement>('[data-panel-row="bot-desktop"]')];
  const button = (within: ParentNode, name: string) => [...within.querySelectorAll("button")].find((entry) => entry.textContent === name);
  return { container, posted, rows, button, close: () => act(async () => root.unmount()) };
}

it("lists each bot's desktop, one with no computer of its own named by where it is, and a leftover by its id", async () => {
  const shown = await showDesktops([
    desktop({}),
    desktop({ name: "tako-vps-bbbbbbbbbbbb", state: "exited", vpsAlias: "own-host", ownerName: "Quill" }),
    desktop({ name: "tako-vps-cccc12345678", state: "dead", ownerName: null, orphaned: true }),
  ]);
  expect(shown.rows().map((row) => row.textContent)).toEqual([
    "Nova's desktopRunningRestartRemove",
    "Leftover desktop · ID 12345678Needs attentionRemove",
    "Quill's desktopown-hostStoppedRemove",
  ]);
  expect(shown.container.textContent).not.toContain("tako-computer-");
  await shown.close();
});

it("removes a desktop only once it is confirmed, naming the desktop and where it is", async () => {
  const shown = await showDesktops([desktop({})]);
  await act(async () => shown.button(shown.rows()[0]!, "Remove")!.click());
  const dialog = document.querySelector('[role="alertdialog"]')!;
  expect(dialog.textContent).toContain("Remove Nova's desktop?");
  expect(shown.posted).toEqual([]);
  await act(async () => shown.button(dialog, "Remove")!.click());
  await vi.waitFor(() => expect(shown.posted).toEqual([{ path: "/api/computers/vps/tako-vps-aaaaaaaaaaaa/remove", body: { confirmName: "tako-vps-aaaaaaaaaaaa", alias: GARAGE.alias } }]));
  await vi.waitFor(() => expect(shown.rows()).toEqual([]));
  await shown.close();
});

it("lets a stuck desktop be restarted while its bot works, but not removed", async () => {
  const shown = await showDesktops([desktop({ inUse: true })]);
  expect(shown.button(shown.rows()[0]!, "Restart")!.disabled).toBe(false);
  expect(shown.button(shown.rows()[0]!, "Remove")!.disabled).toBe(true);
  await shown.close();
});

it("lets a desktop be removed at the next opening once the person has handed its bot's computer back", async () => {
  const held = await showDesktops([desktop({ inUse: true })]);
  expect(held.rows()[0]!.textContent).toContain("In use");
  await held.close();
  await act(async () => publishLiveFrame({ kind: "computer-control", botId: "b1", held: false, helpReason: null }));
  const handedBack = await showDesktops([desktop({})]);
  await vi.waitFor(() => expect(handedBack.button(handedBack.rows()[0]!, "Remove")!.disabled).toBe(false));
  await handedBack.close();
});

it("keeps the desktops it could read beside the reason others are missing", async () => {
  const shown = await showDesktops([desktop({})], { available: false, problem: "Couldn't reach own-host." });
  expect(shown.rows()).toHaveLength(1);
  expect(shown.container.textContent).toContain("Couldn't reach own-host.");
  await shown.close();
});
