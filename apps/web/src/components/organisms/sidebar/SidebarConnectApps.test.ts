import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

import { initialState } from "@/state/store";

vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ state: initialState, dispatch: vi.fn() }) }));

import { APP_FACES, ConnectAppsButton, POPULAR_APPS, appFaces, useSidebarApps } from "./SidebarConnectApps";

const SidebarConnectApps = ({ circle = false }: { circle?: boolean }) => createElement(ConnectAppsButton, { circle, faces: useSidebarApps().faces });

const card = (slug: string) => ({ slug, label: slug, logo: `https://logos.example/${slug}.png`, domain: null });

describe("the Connect apps faces", () => {
  it("shows popular apps until something is connected", () => {
    expect(appFaces([], new Map()).map((face) => face.slug)).toEqual(POPULAR_APPS.map((app) => app.slug));
  });

  it("shows grok's featured apps not yet connected, in order, and never more than three", () => {
    const cards = new Map([["github", card("github")], ["gmail", card("gmail")]]);
    expect(appFaces(["github", "linear"], cards).map((face) => face.slug)).toEqual(["gmail", "notion", "figma"]);
    expect(appFaces(["gmail", "figma"], cards).map((face) => face.slug)).toEqual(["notion", "linear", "github"]);
    const many = new Map(["a", "b", "c", "d"].map((slug) => [slug, card(slug)]));
    expect(appFaces(["a", "b", "c", "d"], many)).toHaveLength(APP_FACES);
  });

  it("is an apps-grid button with no faces on the collapsed rail", () => {
    const html = renderToStaticMarkup(createElement(SidebarConnectApps, { circle: true }));
    expect(html).toContain('data-icon-name="grid-plus"');
    expect(html).not.toContain("data-app-face");
  });
});
