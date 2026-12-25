// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("./platform", () => ({ usePlatform: () => ({ appVersion: "1.2.13", native: true }) }));
const launch = vi.hoisted(() => ({ updated: true as boolean, offline: false, newest: "0.2.35" }));
vi.mock("@/lib/release-notes", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/release-notes")>(),
  updatedThisLaunch: () => launch.updated,
  loadReleases: async () => launch.offline ? [] : [launch.newest, "0.2.34", "0.2.33", "0.2.32"].map((version) => ({ version, date: "2026-11-27", items: [{ text: `Phone line ${version}`, area: "phone", kind: "fixed" }] })),
}));
vi.mock("./sheets/UpdatesPage", () => ({ WhatsNewPage: ({ notes }: { notes: { items: { text: string }[] }[] }) => createElement("div", { "data-whats-new-sheet": "" }, notes.flatMap((release) => release.items.map((item) => item.text)).join("|")) }));

import { PhoneUpdatedLine } from "./PhoneUpdatedLine";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root, saved: Map<string, string>;
const sheet = () => document.querySelector("[data-whats-new-sheet]");
async function render() {
  await act(async () => { root.render(createElement(PhoneUpdatedLine)); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

beforeEach(() => {
  saved = new Map();
  launch.updated = true;
  launch.offline = false;
  launch.newest = "0.2.35";
  saved.set("tako-whats-new:phone-release", "0.2.32");
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value), removeItem: (key: string) => void saved.delete(key) });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const reopen = () => { act(() => root.unmount()); root = createRoot(host); };

describe("PhoneUpdatedLine on every 5th version", () => {
  it("shows nothing for releases that are not a multiple of 5", async () => {
    launch.newest = "0.2.34";
    await render();
    expect(sheet()).toBeNull();
  });

  it("opens one sheet at 0.2.35 with every line since the last release it showed, then not again", async () => {
    await render();
    expect(sheet()?.textContent).toBe("Phone line 0.2.35|Phone line 0.2.34|Phone line 0.2.33");
    reopen();
    launch.updated = false;
    await render();
    expect(sheet()).toBeNull();
  });

  it("shows the notes on the next launch when the changelog could not be read on the first, then not again", async () => {
    launch.offline = true;
    await render();
    expect(sheet()).toBeNull();
    reopen();
    launch.updated = false;
    launch.offline = false;
    await render();
    expect(sheet()?.textContent).toBe("Phone line 0.2.35|Phone line 0.2.34|Phone line 0.2.33");
    reopen();
    await render();
    expect(sheet()).toBeNull();
  });

  it("shows nothing when the phone did not update, even if a release is out", async () => {
    launch.updated = false;
    await render();
    expect(sheet()).toBeNull();
  });

  it("shows nothing on a fresh install", async () => {
    saved.delete("tako-whats-new:phone-release");
    await render();
    expect(sheet()).toBeNull();
  });
});
