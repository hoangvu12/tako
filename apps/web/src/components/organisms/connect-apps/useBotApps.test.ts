import { afterAll, describe, expect, it, vi } from "vite-plus/test";

import type { ConnectedApps } from "@/state/server-data/connected-apps";
import type { AppCard } from "@/components/atoms/icons/ServiceIcon";

vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
});
afterAll(() => vi.unstubAllGlobals());

const { botAppsFrom } = await import("./useBotApps");

const card = (slug: string, label: string): AppCard => ({ slug, label, blurb: `${label} things`, logo: `https://logo.test/${slug}.png`, domain: `${slug}.com` });
const cards = new Map([card("gmail", "Gmail"), card("slack", "Slack"), card("hubspot", "HubSpot")].map((entry) => [entry.slug, entry]));
const inventory = (working: Record<string, boolean>, state: ConnectedApps["state"] = "ready"): Pick<ConnectedApps, "state" | "known" | "accounts"> => ({
  state,
  known: state !== "unread",
  accounts: Object.entries(working).map(([app, works]) => ({ id: `acc_${app}`, app, label: "Work", way: "sign-in" as const, connectedAt: 1, ...(works ? {} : { needsReconnect: true as const }) })),
});

describe("the connected apps as one bot sees them", () => {
  it("is still checking until the account list has loaded", () => {
    expect(botAppsFrom({}, inventory({}, "unread"), cards)).toEqual({ phase: "loading", apps: [], connectedSlugs: [] });
  });

  it("says it does not know, rather than nothing is connected, when the account store could not be read", () => {
    expect(botAppsFrom({}, inventory({ gmail: true }, "home-offline"), cards)).toEqual({ phase: "unknown", apps: [], connectedSlugs: [] });
  });

  it("lists only apps with an account that works, in name order, with the catalog's name and mark", () => {
    const { phase, apps, connectedSlugs } = botAppsFrom({}, inventory({ hubspot: true, notion: false, gmail: true }), cards);
    expect(phase).toBe("ready");
    expect(connectedSlugs).toEqual(["gmail", "hubspot"]);
    expect(apps.map((app) => [app.slug, app.label, app.blurb, app.scope])).toEqual([
      ["gmail", "Gmail", "Gmail things", "write"],
      ["hubspot", "HubSpot", "HubSpot things", "write"],
    ]);
    expect(apps[0]!.card).toEqual({ logo: "https://logo.test/gmail.png", domain: "gmail.com", label: "Gmail" });
  });

  it("names an app by its slug until the catalog knows it", () => {
    const [app] = botAppsFrom({}, inventory({ google_calendar: true }), new Map()).apps;
    expect(app).toMatchObject({ slug: "google_calendar", label: "Google calendar", blurb: "", card: { logo: null, domain: null } });
  });

  it("counts an app that needs no sign-in as ready, marked as included, with the bot's own limit on it", () => {
    const { apps, connectedSlugs } = botAppsFrom({ connectorScopes: { apps: { rss: "read" } } }, inventory({ gmail: true }), new Map([...cards, ["rss", { ...card("rss", "RSS Feed"), included: true as const }]]));
    expect(connectedSlugs).toEqual(["gmail", "rss"]);
    expect(apps.map((app) => [app.slug, app.scope, app.included])).toEqual([["gmail", null, undefined], ["rss", "read", true]]);
  });

  it("reads each app's switch from the bot: scoped, read-only, or all off", () => {
    const connected = inventory({ gmail: true, slack: true });
    const scoped = botAppsFrom({ connectorScopes: { apps: { gmail: "read" } } }, connected, cards).apps;
    expect(scoped.map((app) => app.scope)).toEqual(["read", null]);
    const off = botAppsFrom({ composio: false }, connected, cards).apps;
    expect(off.map((app) => app.scope)).toEqual([null, null]);
  });
});
