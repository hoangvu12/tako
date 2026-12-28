// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { appVersion } from "@/lib/app-links";
import { setLocale } from "@/lib/i18n";
import { AboutDialog, aboutVersionLines } from "./AboutDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const names = (selector: string) => [...dialog()!.querySelectorAll(selector)].map((control) => control.getAttribute("aria-label") ?? control.textContent);

async function about({ takoDesktop, host = "bots.example.test", open = true }: { takoDesktop?: object; host?: string; open?: boolean } = {}): Promise<string> {
  vi.stubGlobal("takoDesktop", takoDesktop);
  vi.stubGlobal("location", { host, href: `http://${host}/`, origin: `http://${host}`, hostname: host.split(":")[0], search: "", pathname: "/", hash: "", protocol: "http:" });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(AboutDialog, { open, onClose: () => {} })));
  return dialog()?.textContent ?? "";
}

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("about", () => {
  it("closes from its corner and offers Copy version info", async () => {
    await about();
    expect(names("button").filter((name) => name === "Close")).toHaveLength(1);
    expect(names("button")).toContain("Copy version info");
  });

  it("says source-available, never open source or Apache, and links the license and the bundled notices", async () => {
    const text = await about();
    expect(text).toContain("Source-available. Free for personal use.");
    expect(text).not.toMatch(/open.?source|apache|github/i);
    expect(names("button, a")).toEqual(expect.arrayContaining(["Releases", "License", "Third-party notices"]));
    const opened: unknown[] = [];
    vi.stubGlobal("open", (url: string) => { opened.push(url); return null; });
    act(() => [...dialog()!.querySelectorAll("button")].find((row) => row.textContent === "Third-party notices")!.click());
    expect(opened).toEqual(["/third-party-notices.txt"]);
  });

  it("draws nothing while closed", async () => {
    expect(await about({ open: false })).toBe("");
  });

  it("in the app on this computer, shows the app's own version on one line", async () => {
    const text = await about({ takoDesktop: { platform: "darwin", app: { version: "0.1.127", ownPage: true } }, host: "127.0.0.1:8799" });
    expect(text).toContain("Version 0.1.127 · macOS");
    expect(text).not.toContain("Connected to");
  });

  it("in the app on another server, shows the app's own version and names that server with the version it runs", async () => {
    const text = await about({ takoDesktop: { platform: "darwin", app: { version: "0.1.127", ownPage: false } } });
    expect(text).toContain("Version 0.1.127 · macOS");
    expect(text).toContain(`Connected to bots.example.test · version ${appVersion()}`);
  });

  it("in a browser, keeps the page's version on one line", async () => {
    const text = await about();
    expect(text).toContain(`Version ${appVersion()}`);
    expect(text).not.toContain("Connected to");
  });

  it("names the server as it was saved, in the person's language", () => {
    const app = { version: "0.1.127", ownPage: false };
    expect(aboutVersionLines({ app, bundle: "0.1.116", platform: "macOS", server: "Office Mac" })).toEqual([
      "Version 0.1.127 · macOS",
      "Connected to Office Mac · version 0.1.116",
    ]);
    setLocale("de");
    expect(aboutVersionLines({ app, bundle: "0.1.116", platform: "macOS", server: "Office Mac" })).toEqual([
      "Version 0.1.127 · macOS",
      "Verbunden mit Office Mac · Version 0.1.116",
    ]);
  });
});
