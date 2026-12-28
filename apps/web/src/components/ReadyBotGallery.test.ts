// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { forgetAnswers } from "@/state/server-data/kept-answers";

const opened = vi.hoisted(() => ({ dispatch: vi.fn(), state: { config: null, bots: [], instances: [] } as { config: object | null; bots: object[]; instances: object[] } }));
const made = vi.hoisted(() => ({ defaults: { profile: {}, memory: {}, skills: [], routines: [] } as { profile: Record<string, unknown>; memory: object; skills: unknown[]; routines: unknown[] }, create: vi.fn() }));
vi.mock("@/state/store", () => ({
  useStore: () => ({ dispatch: opened.dispatch, state: opened.state }),
  api: vi.fn(async () => ({ defaults: made.defaults, suggestedName: "Nova", modelSelection: { instanceId: "", model: "" } })),
}));
vi.mock("@/lib/create-configured-bot", () => ({ createConfiguredBot: made.create }));
vi.mock("@/lib/new-bot", async (actual) => ({ ...await actual<typeof import("@/lib/new-bot")>(), announceNewBot: vi.fn() }));

const { ReadyBotGallery } = await import("./ReadyBotGallery");
const { READY_BOTS } = await import("@/lib/ready-bots");

let root: Root;
let host: HTMLElement;
const onAdded = vi.fn();

function render(search = "") {
  flushSync(() => root.render(createElement(ReadyBotGallery, { search, onAdded })));
}
const cards = () => [...host.querySelectorAll("[data-ready-bot]")].map((card) => card.getAttribute("data-ready-bot"));
const button = (name: string) => [...host.querySelectorAll("button")].find((candidate) =>
  candidate.textContent === name || candidate.getAttribute("aria-label") === name)!;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  opened.state = { config: null, bots: [], instances: [] };
  forgetAnswers();
  opened.dispatch.mockReset();
  made.defaults = { profile: {}, memory: {}, skills: [], routines: [] };
  made.create.mockReset();
  made.create.mockImplementation(async (draft: { bot: { name: string } }) => ({ bot: { id: "new-bot", name: draft.bot.name }, warnings: [] }));
  onAdded.mockClear();
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("ready-made bots gallery", () => {
  it("shows every ready-made bot with its own Add button", () => {
    render();
    expect(cards()).toEqual(READY_BOTS.map((bot) => bot.id));
    const labels = [...host.querySelectorAll("button[aria-label^='Add ']")].map((add) => add.getAttribute("aria-label"));
    expect(new Set(labels).size).toBe(READY_BOTS.length);
    expect(host.querySelector(`[data-ready-bot="${READY_BOTS[0]!.id}"]`)?.getAttribute("title")).toBe(READY_BOTS[0]!.description);
  });

  it("narrows to a category and back to all", () => {
    render();
    flushSync(() => button("Design").click());
    expect(cards()).toEqual(["design-critic"]);
    expect(button("Design").getAttribute("aria-pressed")).toBe("true");
    flushSync(() => button("All").click());
    expect(cards()).toHaveLength(READY_BOTS.length);
  });

  it("follows the Templates search and hides itself when nothing matches", () => {
    render("receipts");
    expect(cards()).toEqual(["bookkeeper"]);
    render("no bot is called this");
    expect(host.querySelector("section")).toBeNull();
  });

  it("makes the chosen bot in one click, filled in from it", async () => {
    render();
    flushSync(() => button("Add Penny, Bookkeeper").click());
    await vi.waitFor(() => expect(onAdded).toHaveBeenCalledWith({ id: "new-bot", name: "Penny" }));
    expect(opened.dispatch).toHaveBeenCalledWith({ type: "botCreationPending", on: true });
    expect(opened.dispatch).toHaveBeenLastCalledWith({ type: "botCreationPending", on: false });
  });

  it("says on the bot's own card why it could not be made, until Add is pressed again", async () => {
    made.create.mockRejectedValueOnce(new Error("The folder is gone"));
    const card = () => host.querySelector('[data-ready-bot="bookkeeper"]')!;
    render();
    flushSync(() => button("Add Penny, Bookkeeper").click());
    await vi.waitFor(() => expect(card().querySelector("[role=alert]")?.textContent).toBe("The folder is gone"));
    expect(host.querySelectorAll("[role=alert]")).toHaveLength(1);
    expect(onAdded).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(button("Add Penny, Bookkeeper").disabled).toBe(false));
    flushSync(() => button("Add Penny, Bookkeeper").click());
    await vi.waitFor(() => expect(onAdded).toHaveBeenCalledWith({ id: "new-bot", name: "Penny" }));
    expect(host.querySelector("[role=alert]")).toBeNull();
  });
});
