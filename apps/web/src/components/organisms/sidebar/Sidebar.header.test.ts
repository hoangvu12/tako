import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { initialDesktopCapabilities } from "@/lib/desktop";
import { setLocale } from "@/lib/i18n";
import type { SidebarDensity } from "@/lib/sidebar-preferences";
import { StoreProvider } from "@/state/store";

const fixture = vi.hoisted(() => ({
  density: "comfortable" as SidebarDensity,
  advanced: true,
  windowChrome: undefined as "mac-inset" | "win-caption" | "native" | undefined,
  hostLabel: undefined as string | undefined,
}));

vi.mock("@/lib/sidebar-preferences", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/sidebar-preferences")>(),
  useSidebarDensity: () => fixture.density,
}));
vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => {
    const capabilities = initialDesktopCapabilities();
    const host = { ...capabilities.host, label: fixture.hostLabel ?? capabilities.host.label };
    return { capabilities: { ...capabilities, host, windowChrome: fixture.windowChrome }, ready: true };
  },
}));

import { Sidebar } from "./Sidebar";

const render = () => renderToStaticMarkup(
  createElement(StoreProvider, null, createElement(Sidebar, { beside: 300, open: true, onClose: () => {} })),
);

beforeEach(() => {
  fixture.density = "comfortable";
  fixture.advanced = true;
  fixture.windowChrome = undefined;
  fixture.hostLabel = undefined;
  vi.stubGlobal("window", { innerWidth: 1280, addEventListener: () => {}, location: { protocol: "http:", search: "" } });
  setLocale("en");
});

afterEach(() => {
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("sidebar header", () => {
  it.each(["comfortable", "icons"] as const)("keeps add, the button that collapses or expands it and no activity menu in Simple mode at %s density; open or as avatars it drops the Inbox", (density) => {
    fixture.advanced = false;
    fixture.density = density;
    const html = render();
    expect(html).not.toContain('aria-label="Inbox"');
    expect(html).not.toContain('aria-label="Active threads"');
    expect(html).toContain('aria-label="New bot"');
    expect(html).toContain(density === "icons" ? 'aria-label="Expand sidebar" aria-expanded="false"' : 'aria-label="Collapse sidebar" aria-expanded="true"');
    expect(html, "the edge that is dragged, open or as avatars, so the avatars are never a dead end").toMatch(/role="separator" aria-label="Resize sidebar"/);
  });
});

describe("sidebar top row", () => {
  const desktop = () => vi.stubGlobal("window", {
    innerWidth: 1280,
    addEventListener: () => {},
    location: { protocol: "http:", search: "" },
    takoDesktop: { workspaces: { state: () => new Promise(() => {}), menu: () => Promise.resolve() } },
  });
  const topRow = (html: string) => {
    const start = html.indexOf("data-sidebar-top-row");
    const end = html.indexOf('aria-label="New bot"');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return html.slice(start, end);
  };
  const order = (row: string) => ({
    lights: row.indexOf("data-traffic-light-space"),
    slot: row.indexOf("data-sidebar-top-slot"),
    spacer: row.indexOf("data-sidebar-top-spacer"),
    buttons: row.indexOf("data-sidebar-top-buttons"),
  });

  it.each(["mac-inset", "win-caption"] as const)("on %s has the sidebar button first, then search and + at its right end, in a row that drags the window", (windowChrome) => {
    fixture.windowChrome = windowChrome;
    desktop();
    const html = render();
    const row = topRow(html);
    expect(row).toContain("-webkit-app-region:drag");
    const { lights, slot, buttons } = order(row);
    expect(lights > -1, "room for the traffic lights").toBe(windowChrome === "mac-inset");
    const names = [...html.slice(html.indexOf("data-sidebar-top-row")).matchAll(/<button[^>]*?aria-label="([^"]*)"/g)].map(([, name]) => name);
    expect(names.slice(0, 3)).toEqual(["Collapse sidebar", "Search", "New bot"]);
    expect(row.indexOf('aria-label="Collapse sidebar"')).toBeLessThan(slot);
    expect(buttons).toBeGreaterThan(slot);
  });

  it("draws no window buttons in a browser, where the browser has its own", () => {
    const row = topRow(render());
    expect(row).not.toContain("data-traffic-light-space");
    const { spacer, buttons } = order(row);
    expect(buttons).toBeGreaterThan(spacer);
  });

  it("folded, keeps only the sidebar button on top, and stacks search and + over Apps and the account at the foot", () => {
    fixture.density = "icons";
    fixture.windowChrome = "mac-inset";
    desktop();
    const html = render();
    const foot = html.indexOf("data-sidebar-rail-buttons");
    const names = (part: string) => [...part.matchAll(/<button[^>]*?aria-label="([^"]*)"/g)].map(([, name]) => name);
    const above = names(html.slice(html.indexOf("data-sidebar-top-row"), foot));
    expect(above[0]).toBe("Expand sidebar");
    expect(above).not.toContain("Search");
    expect(names(html.slice(foot)).slice(0, 3)).toEqual(["Search", "New bot", "Connect apps"]);
    expect(html.indexOf("data-sidebar-account")).toBeGreaterThan(html.indexOf('data-sidebar-nav="apps"'));
    expect(html.match(/aria-label="New bot"/g)).toHaveLength(1);
  });
});
