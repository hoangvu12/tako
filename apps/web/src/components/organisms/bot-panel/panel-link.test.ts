import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

import { BOT_SETTINGS_SECTION_IDS } from "@/lib/last-bot-section";
import { resolveTarget, sectionTarget } from "./page-registry";
import { pendingPanelModal, takePanelModalRequest } from "@/components/organisms/bot-panel/modals/panel-modal";
import { linkTarget, openBotSettings, openBotSettingsPage, usePanelLink, type PanelLink } from "./panel-link";

const asked = () => {
  const request = pendingPanelModal();
  if (request) takePanelModalRequest(request);
  return request?.page;
};
const link = (extra: Partial<PanelLink> & Pick<PanelLink, "section">): PanelLink => ({ nonce: 1, ...extra });

describe("named links into a bot's settings", () => {
  it("opens settings exactly as toggleSettings did, with or without a bot", () => {
    const dispatch = vi.fn();
    openBotSettings(dispatch, "usage");
    openBotSettings(dispatch, "access", { botId: "atlas", page: "folder" });
    expect(dispatch.mock.calls).toEqual([
      [{ type: "toggleSettings", open: true, section: "usage" }],
      [{ type: "toggleSettings", open: true, section: "access", botId: "atlas" }],
    ]);
    expect(Object.keys(dispatch.mock.calls[0]![0])).not.toContain("botId");
  });

  it("lands the access callers on the page or dialog that holds what they are about, else on the Access card", () => {
    expect(linkTarget("access", link({ section: "access", page: "library" }))).toEqual({ tab: "advanced", page: "library" });
    expect(linkTarget("access", link({ section: "access", page: "folder" }))).toEqual({ tab: "advanced" });
    expect(asked()).toBe("folder");
    expect(linkTarget("access", link({ section: "access", page: "mcp" }))).toEqual({ tab: "advanced", sheet: "tools" });
    expect(linkTarget("access", link({ section: "access", page: "tools" }))).toEqual({ tab: "advanced", sheet: "tools" });
    expect(resolveTarget(linkTarget("access", link({ section: "access" })))).toEqual({ tab: "advanced", anchor: "access" });
    expect(asked()).toBeUndefined();
  });

  it("lands a link that names a card on that card, on its section's tab, and on no other section", () => {
    expect(linkTarget("overview", link({ section: "overview", anchor: "conversations" }))).toEqual({ tab: "details", anchor: "conversations" });
    expect(linkTarget("access", link({ section: "access", anchor: "conversations" }))).toEqual({ tab: "advanced", anchor: "conversations" });
    expect(linkTarget("usage", link({ section: "overview", anchor: "conversations" }))).toEqual(sectionTarget("usage"));
  });

  it("never applies a link's page to another section, and falls back to the section's own place", () => {
    for (const id of BOT_SETTINGS_SECTION_IDS) {
      expect(linkTarget(id, null)).toEqual(sectionTarget(id));
      if (id !== "access") expect(linkTarget(id, link({ section: "access", page: "library" }))).toEqual(sectionTarget(id));
    }
  });

  it("makes every open a new link, so the same one followed twice is seen twice", () => {
    const seen: PanelLink[] = [];
    const Probe = () => {
      const current = usePanelLink();
      if (current) seen.push(current);
      return null;
    };
    openBotSettings(vi.fn(), "usage");
    renderToStaticMarkup(createElement(Probe));
    openBotSettings(vi.fn(), "usage");
    renderToStaticMarkup(createElement(Probe));
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toBe(seen[1]);
    expect(seen.map(({ section }) => section)).toEqual(["usage", "usage"]);
    expect(seen[1]!.nonce).toBeGreaterThan(seen[0]!.nonce);
  });

  it("lands a job named in the chat on the page of the jobs the bot knows, with that job", () => {
    const job = { id: "start-game", name: "Start a game with an account" };
    expect(resolveTarget(linkTarget("overview", link({ section: "overview", page: "jobs", job })))).toEqual({ tab: "advanced" });
    const request = pendingPanelModal();
    expect(request).toMatchObject({ page: "jobs", job });
    takePanelModalRequest(request!);
  });

  it("opens Bot settings, by name or by the sidebar and search, on the Advanced tab", () => {
    expect(linkTarget("overview", link({ section: "overview", page: "settings" }))).toEqual({ tab: "advanced" });
    const dispatch = vi.fn();
    openBotSettingsPage(dispatch, "atlas");
    expect(dispatch).toHaveBeenCalledWith({ type: "toggleSettings", open: true, section: "overview", botId: "atlas" });
    let landed: PanelLink | null = null;
    const Probe = () => {
      landed = usePanelLink();
      return null;
    };
    renderToStaticMarkup(createElement(Probe));
    expect(linkTarget("overview", landed)).toEqual({ tab: "advanced" });
  });
});
