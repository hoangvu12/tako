// @vitest-environment happy-dom
import { act } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { BOTS_SECTION_ID, userSectionId } from "@/lib/sidebar-layout";
import { SIDEBAR_COLLAPSED_SECTIONS_KEY, SIDEBAR_SECTION_ORDER_KEY, SIMPLE_SIDEBAR_SECTION_ORDER_KEY } from "@/lib/sidebar-preferences";
import { initialState } from "@/state/store";
import { sidebarBot as bot, sidebarPage, type SidebarPageAsked } from "@/testing/sidebar-page";
import { typeInto } from "@/testing/type-into";

const bots = [bot("atlas"), bot("bea"), bot("cleo"), bot("dodo", { section: "Work" }), bot("echo", { section: "Work" })];
const departments = (asked: SidebarPageAsked = {}) => sidebarPage({ bots, sections: ["Work"] }, asked);
const RECENT = { "tako.sidebarBotOrder": "recent", "tako.sidebarNeedsYou": "off" };
const altArrow = { altKey: true };

const pressAndMove = (target: HTMLElement, extra: PointerEventInit = {}) => act(async () => {
  target.closest<HTMLElement>(".overflow-y-auto")!.style.overflowY = "auto";
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: 100, clientY: 27, ...extra }));
  window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 100, clientY: 47 }));
});
const letGo = () => act(async () => {
  window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 }));
  await new Promise((settled) => setTimeout(settled, 400));
});

describe("lifting a bot in the list", () => {
  it("starts once the pointer moves, and lands where it was when the drag is called off", async () => {
    const page = await departments();
    expect(page.all("[data-bot-lifted]")).toEqual([]);
    await pressAndMove(page.row("atlas"));
    expect(page.ids(page.all("[data-bot-lifted]")[0])).toEqual(["atlas"]);
    await letGo();
    expect(page.all("[data-bot-lifted]")).toEqual([]);
    expect(page.actions).toEqual([]);
  });

  it("does not start from a right-click, a modified click or the row's own button", async () => {
    const page = await departments();
    await pressAndMove(page.row("atlas"), { button: 2 });
    await pressAndMove(page.row("atlas"), { metaKey: true });
    await pressAndMove(page.button("Actions for atlas")!);
    expect(page.all("[data-bot-lifted]")).toEqual([]);
  });

  it("is still possible when the lists sort themselves, to move a bot to another section", async () => {
    const page = await departments({ saved: RECENT });
    await pressAndMove(page.row("atlas"));
    expect(page.all("[data-bot-lifted]")).toHaveLength(1);
    await letGo();
  });

  it("is not possible on a phone, nor on a device that may only chat", async () => {
    for (const asked of [{ phone: true }, { session: "chatOnly" as const }]) {
      const page = await departments(asked);
      await pressAndMove(page.row("bea"));
      expect(page.all("[data-bot-lifted]")).toEqual([]);
    }
  });
});

describe("Alt+Up and Alt+Down on a bot", () => {
  it("moves it within its list and says where it went, and stops at the ends", async () => {
    const page = await departments();
    await page.type(page.row("bea"), "ArrowDown", altArrow);
    expect(page.ids().slice(-3)).toEqual(["atlas", "cleo", "bea"]);
    expect(page.find("[aria-live=polite]").textContent).toBe("bea moved to position 3 of 3");
    await page.type(page.row("atlas"), "ArrowUp", altArrow);
    expect(page.ids().slice(-3)).toEqual(["atlas", "cleo", "bea"]);
  });

  it("moves nothing when the lists sort themselves, nor on a device that may only chat", async () => {
    for (const asked of [{ saved: RECENT }, { session: "chatOnly" as const }]) {
      const page = await departments(asked);
      await page.type(page.row("atlas"), "ArrowDown", altArrow);
      expect(page.actions).toEqual([]);
      expect(page.changes).toEqual([]);
    }
  });
});

describe("a section's menu", () => {
  it("offers Rename, Move up, Move down and Delete, and moves the section", async () => {
    const page = await departments();
    expect(await page.menuOf(page.heading("Work"))).toEqual(["Rename", "Move up", "Move down", "Delete"]);
    await page.choose("Move down");
    expect(page.ids()).toEqual(["atlas", "bea", "cleo", "dodo", "echo"]);
  });

  it("offers only the moves for the bots in no department", async () => {
    const page = await departments();
    expect(await page.menuOf(page.heading("Unassigned"))).toEqual(["Move up", "Move down"]);
  });

  it("renames the section in its heading", async () => {
    const page = await departments({ answer: () => ({ sections: ["Clients"], botIds: ["dodo", "echo"] }) });
    await page.menuOf(page.heading("Work"));
    await page.choose("Rename");
    const field = page.find<HTMLInputElement>("[data-section-name-field]");
    expect([field.value, field.getAttribute("aria-label"), document.activeElement]).toEqual(["Work", "Rename section", field]);
    await act(async () => typeInto(field, "Clients"));
    await page.type(field, "Enter");
    await vi.waitFor(() => expect(page.state().sections).toEqual(["Clients"]));
    expect(page.changes).toContainEqual({ path: "/api/sidebar-sections?section=Work", method: "PATCH", body: { name: "Clients" } });
  });

  it("asks before deleting, and says the bots stay", async () => {
    const page = await departments();
    await page.menuOf(page.heading("Work"));
    await page.choose("Delete");
    expect(page.question()!.textContent).toContain("Delete \u201cWork\u201d");
    expect(page.question()!.textContent).toContain("Its bots move to unassigned. No bots are deleted.");
    expect(page.changes).toEqual([]);
  });
});

describe("the order of the sections", () => {
  it("lists a person's own departments first, then Unassigned", async () => {
    const page = await departments();
    expect(page.headings()).toEqual(["Work", "Unassigned"]);
    expect(page.ids()).toEqual(["dodo", "echo", "atlas", "bea", "cleo"]);
  });

  it("shows a department without bots", async () => {
    const page = await sidebarPage({ bots, sections: ["Work", "Empty"] });
    expect(page.headings()).toEqual(["Work", "Empty", "Unassigned"]);
  });

  it("starts from the shared order, and saves a move for this layout alone", async () => {
    const shared = JSON.stringify([userSectionId("Home"), BOTS_SECTION_ID, userSectionId("Work")]);
    const page = await sidebarPage({ bots, sections: ["Work", "Home"] }, { saved: { [SIDEBAR_SECTION_ORDER_KEY]: shared } });
    expect(page.headings()).toEqual(["Home", "Work", "Unassigned"]);
    await page.type(page.heading("Work").querySelector("button")!, "ArrowUp", altArrow);
    expect(page.headings()).toEqual(["Work", "Home", "Unassigned"]);
    expect(JSON.parse(page.storage.get(SIMPLE_SIDEBAR_SECTION_ORDER_KEY)!)).toEqual([userSectionId("Work"), userSectionId("Home"), BOTS_SECTION_ID]);
    expect(page.storage.get(SIDEBAR_SECTION_ORDER_KEY)).toBe(shared);
  });

  it("folds a section with a click and says how many bots it holds", async () => {
    const page = await departments();
    await page.press(page.heading("Work").querySelector("button")!);
    expect(page.heading("Work").querySelector("[aria-expanded=false]")!.textContent).toContain("2");
    await vi.waitFor(() => expect(page.ids()).toEqual(["atlas", "bea", "cleo"]));
  });

  it("shows bots that have no heading even when their section was folded before", async () => {
    const page = await sidebarPage({ bots: [bot("atlas"), bot("bea")], sections: [] }, { saved: { [SIDEBAR_COLLAPSED_SECTIONS_KEY]: JSON.stringify([BOTS_SECTION_ID]) } });
    expect(page.ids()).toEqual(["atlas", "bea"]);
    expect(page.headings()).toEqual([]);
  });
});

const PAUSES = "Its routines, webhooks, reminders and follow-ups pause while it's archived.";
const automation = (botId: string, enabled: boolean) => ({ id: `${botId}-${enabled}`, botId, enabled }) as never;

describe("archiving a bot", () => {
  it.each([
    ["a routine that is on", { routines: [automation("bea", true)] }, true],
    ["a webhook that is on", { webhooks: [automation("bea", true)] }, true],
    ["only what is off, beside another bot's that is on", { routines: [automation("bea", false), automation("main", true)] }, false],
  ])("with %s", async (_with, automations, says) => {
    const page = await sidebarPage({ bots: [bot("bea"), bot("main")], config: { ...initialState.config!, mainBotId: "main" }, ...automations });
    await page.menuOf(page.row("bea"));
    await page.choose("Archive");
    expect(page.question()!.textContent!.includes(PAUSES)).toBe(says);
  });
});

it("the archive question says that a bot's reminder pauses, also when the bot has nothing else", async () => {
  const answer = ({ path }: { path: string }) => (path === "/api/waits" ? { waits: [{ id: "w1", botId: "bea", threadId: "t1", label: "Call the dentist", waitsFor: { kind: "time", at: 1 }, until: 2 }] } : {});
  const page = await sidebarPage({ bots: [bot("bea"), bot("cleo"), bot("main")], config: { ...initialState.config!, mainBotId: "main" } }, { answer });
  await page.menuOf(page.row("bea"));
  await page.choose("Archive");
  await vi.waitFor(() => expect(page.question()!.textContent).toContain(PAUSES));
});

describe("deleting a Chief of Staff", () => {
  const chief = bot("atlas", { chiefOfStaff: true });
  const askToDelete = async (id: string, routines: never[] = []) => {
    const page = await sidebarPage({ bots: [chief, bot("bea"), bot("main")], routines, config: { ...initialState.config!, mainBotId: "main" } }, { answer: ({ body }) => ({ bot: { ...chief, ...body as object } }) });
    await page.menuOf(page.row(id));
    await page.choose("Delete");
    return page;
  };

  it("offers Archive first, which keeps its chats, and archives it as an ordinary bot", async () => {
    const page = await askToDelete("atlas");
    expect(page.question()!.textContent).toContain("It's your chief of staff. Archive it instead to keep its chats.");
    await page.pressButton("Archive instead", page.question()!);
    await vi.waitFor(() => expect(page.changes).toContainEqual({ path: "/api/bots/atlas", method: "PATCH", body: { hidden: true, chiefOfStaff: false } }));
    await vi.waitFor(() => expect(page.question()).toBeNull());
  });

  it.each([[true], [false]])("says that archiving instead pauses its routines, when one is on: %s", async (isOn) => {
    const page = await askToDelete("atlas", [automation("atlas", isOn)]);
    expect(page.question()!.textContent!.includes(PAUSES)).toBe(isOn);
  });

  it("offers nothing else for any other bot", async () => {
    const page = await askToDelete("bea", [automation("bea", true)]);
    expect(page.question()!.textContent).not.toContain(PAUSES);
    expect(page.button("Delete", page.question()!)).toBeDefined();
    expect(page.button("Archive instead", page.question()!)).toBeUndefined();
  });
});
