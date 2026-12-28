// @vitest-environment happy-dom
import { act } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { SIDEBAR_DENSITY_KEY } from "@/lib/sidebar-preferences";
import { sidebarBot as bot, sidebarPage } from "@/testing/sidebar-page";

const bots = [bot("atlas"), bot("bea"), bot("dodo", { section: "Work" })];
const chief = (extra = {}) => bot("chief", { chiefOfStaff: true, ...extra });

describe("the wide sidebar", () => {
  it("leads with the main bot, under no heading, when it is the only one outside every department", async () => {
    const page = await sidebarPage({ bots: [chief(), bot("dodo", { section: "Work" })], sections: ["Work"] });
    expect(page.ids()).toEqual(["chief", "dodo"]);
    expect(page.headings()).toEqual(["Work"]);
  });

  it("shows pinned bots as tiles above the list, a pinned main bot among them", async () => {
    const page = await sidebarPage({ bots: [chief(), bot("atlas", { pinned: true }), bot("bea"), bot("dodo", { section: "Work", pinned: true })], sections: ["Work"] });
    expect([page.tiles(), page.rows()]).toEqual([["atlas", "dodo"], ["chief", "bea"]]);
    expect(page.headings()).toEqual(["Work", "Unassigned"]);
    await page.update((state) => ({ ...state, bots: [chief({ pinned: true }), bot("atlas", { pinned: true }), bot("bea")], sections: [] }));
    expect([page.tiles(), page.rows()]).toEqual([["chief", "atlas"], ["bea"]]);
  });

  it("opens the search window from the search button and leaves the list as it was", async () => {
    const page = await sidebarPage({ bots, sections: ["Work"] });
    const opened = vi.fn();
    window.addEventListener("tako:open-command-palette", opened, { once: true });
    await page.pressButton("Search");
    expect(opened).toHaveBeenCalledOnce();
    expect(page.rows()).toEqual(["dodo", "atlas", "bea"]);
  });

  it("makes a bot at once from +, which a device that may only chat does not get", async () => {
    const owner = await sidebarPage({ bots });
    await owner.pressButton("New bot");
    expect(owner.actions).toEqual([{ type: "newBot" }]);
    const guest = await sidebarPage({ bots }, { session: "chatOnly" });
    expect(guest.button("New bot")).toBeUndefined();
    expect(guest.button("Search")).toBeDefined();
  });
});

describe("the column of avatars", () => {
  it("keeps the order, without headings or words, and opens again from its button", async () => {
    const page = await sidebarPage({ bots, sections: ["Work"] }, { avatars: true });
    expect(page.ids()).toEqual(["dodo", "atlas", "bea"]);
    expect(page.headings()).toEqual([]);
    expect(page.all("[data-sidebar-rail-separator]")).toHaveLength(1);
    expect(page.row("atlas").textContent).not.toContain("atlas");
    await page.pressButton("Expand sidebar");
    await vi.waitFor(() => expect(page.headings()).toEqual(["Work", "Unassigned"]));
    expect(page.storage.get(SIDEBAR_DENSITY_KEY)).toBe("comfortable");
  });

  it("offers no renaming, as there is no name to type over", async () => {
    const page = await sidebarPage({ bots }, { avatars: true });
    expect(await page.menuOf(page.row("atlas"))).not.toContain("Rename bot");
    const wide = await sidebarPage({ bots });
    expect(await wide.menuOf(wide.row("atlas"))).toContain("Rename bot");
  });
});

describe("a window made narrow and wide again", () => {
  it("still asks what it asked, and still shows the team a link brought", async () => {
    const asking = await sidebarPage({ bots });
    await asking.menuOf(asking.row("atlas"));
    await asking.choose("Delete");
    const asked = asking.question()!.textContent;
    for (const isPhone of [true, false]) {
      await asking.narrowTo(isPhone);
      expect(asking.question()?.textContent).toBe(asked);
    }

    let bring: (url: string) => void = () => {};
    vi.stubGlobal("takoDesktop", { onPackageInstall: (listener: (url: string) => void) => { bring = listener; return () => {}; } });
    const page = await sidebarPage({ bots });
    await act(async () => bring("https://example.com/team.json"));
    const link = () => [...document.querySelectorAll("input")].some((field) => field.value === "https://example.com/team.json");
    await vi.waitFor(() => expect(link()).toBe(true), 10_000);
    for (const isPhone of [true, false]) {
      await page.narrowTo(isPhone);
      expect(link()).toBe(true);
    }
  });
});
