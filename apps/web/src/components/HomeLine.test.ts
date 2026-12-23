// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { HomeLine } from "./HomeLine";

let host: HTMLDivElement;
let root: Root;
const ais = vi.hoisted(() => ({ instances: [] as unknown[] }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: { instances: ais.instances } }) }));
vi.mock("@/components/onboarding/ConnectAi", () => ({ ConnectAiDialog: () => createElement("div", { "data-connect-ai": "" }) }));
vi.mock("@/components/EngineLibrary", () => ({ engineReady: (instance: { ready?: boolean }) => instance.ready === true }));
const mount = async (line: ReturnType<typeof vi.fn>, remote = false) => {
  window.duskDesktop = { workspaces: { line }, ...(remote ? { remoteClient: { active: true } } : {}) } as unknown as typeof window.duskDesktop;
  flushSync(() => root.render(createElement(HomeLine)));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); delete window.duskDesktop; });

it("says the one line main has for the next page, in plain words, and nothing when there is none", async () => {
  await mount(vi.fn().mockResolvedValue({ place: "Office" }));
  await vi.waitFor(() => expect(host.querySelector("[data-home-line] span")?.textContent).toContain("Your bots moved to Office."));
  flushSync(() => root.unmount()); root = createRoot(host);
  await mount(vi.fn().mockResolvedValue(null));
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(host.innerHTML).toBe("");
});

it("asks once; a later null (a strict-mode remount) never takes the line back, and a browser or an older app shows nothing", async () => {
  const line = vi.fn().mockResolvedValueOnce({ place: "Office" }).mockResolvedValue(null);
  await mount(line);
  await vi.waitFor(() => expect(host.querySelector("[data-home-line]")).not.toBeNull());
  flushSync(() => root.render(createElement(HomeLine)));
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(host.querySelector("[data-home-line]")).not.toBeNull();
  flushSync(() => root.unmount()); root = createRoot(host);
  window.duskDesktop = { workspaces: {} } as unknown as typeof window.duskDesktop;
  flushSync(() => root.render(createElement(HomeLine)));
  expect(host.innerHTML).toBe("");
  flushSync(() => root.unmount()); root = createRoot(host);
  await mount(vi.fn().mockResolvedValue({ place: "Office" }), true);
  expect(host.innerHTML, "a phone's view of the page never shows the desktop's line").toBe("");
});

it("with the new-user setup skipped, the clean workspace still offers connecting an AI while none is ready", async () => {
  ais.instances = [{ ready: false, instanceId: "claude", driver: "claudeCode" }];
  await mount(vi.fn().mockResolvedValue({ place: "Office" }));
  await vi.waitFor(() => expect(host.querySelector("[data-home-line-ai]")?.textContent).toBe("Connect an AI"));
  expect(host.querySelector("[data-connect-ai]")).toBeNull();
  flushSync(() => (host.querySelector("[data-home-line-ai]") as HTMLButtonElement).click());
  expect(host.querySelector("[data-connect-ai]")).not.toBeNull();
});
