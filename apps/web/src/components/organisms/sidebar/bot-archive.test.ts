// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ api: vi.fn(), dispatch: vi.fn(), state: {} as AppState }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: fixture.api,
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
}));

const { initialState } = await import("@/state/store");
const { archivableChief, archiveBotWithNotice } = await import("./bot-archive");
const { Toasts } = await import("@/components/molecules/Toasts");
const { botConfirmCopy } = await import("./ArchivedBotsPanel");

const make = (id: string, extra: Partial<Bot> = {}): Bot => ({
  id, threadId: `${id}-thread`, name: id[0]!.toUpperCase() + id.slice(1), title: "", description: "", notifications: true,
  color: "green", unread: false, messages: [], modelSelection: { instanceId: "claude", model: "claude-opus-5-5" }, ...extra,
});
const archive = (...asked: Parameters<typeof archiveBotWithNotice>) => act(() => archiveBotWithNotice(...asked));
const shown = () => document.querySelector("[data-toast]")?.textContent ?? "";
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("[data-toast] button")].find((one) => one.textContent === label);
const scout = make("scout");
const nova = make("nova");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(createElement(Toasts)));
  fixture.api.mockReset();
  fixture.dispatch.mockReset();
  fixture.state = { ...initialState, bots: [scout, nova], selectedId: "scout" };
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

describe("archiving a bot", () => {
  it("hides it, opens the next bot when it was on screen, and offers Undo", async () => {
    fixture.api.mockResolvedValue({ bot: { ...scout, hidden: true } });
    await archive(scout, { bots: [scout, nova], selectedId: "scout", dispatch: fixture.dispatch });
    expect(fixture.api).toHaveBeenCalledWith("/api/bots/scout", { method: "PATCH", body: JSON.stringify({ hidden: true }) });
    expect(fixture.dispatch.mock.calls).toEqual([
      [{ type: "botPatched", bot: { ...scout, hidden: true } }],
      [{ type: "select", id: "nova" }],
    ]);
    expect(shown()).toContain("Scout archived");
    fixture.api.mockResolvedValue({ bot: scout });
    await act(async () => { button("Undo")!.click(); });
    expect(fixture.api).toHaveBeenLastCalledWith("/api/bots/scout", { method: "PATCH", body: JSON.stringify({ hidden: false }) });
  });

  it("stays on the open bot when another one is archived, and says why a failure failed", async () => {
    fixture.api.mockResolvedValueOnce({ bot: { ...nova, hidden: true } }).mockRejectedValueOnce(new Error("Server is offline"));
    await archive(nova, { bots: [scout, nova], selectedId: "scout", dispatch: fixture.dispatch });
    expect(fixture.dispatch.mock.calls.map(([action]) => action.type)).toEqual(["botPatched"]);
    await archive(nova, { bots: [scout, nova], selectedId: "scout", dispatch: fixture.dispatch });
    expect(shown()).toContain("Server is offline");
    expect(button("Undo")).toBeUndefined();
  });

  it("archives a Chief of Staff, which stops being the Chief, instead of losing its chats to a delete", async () => {
    const chief = make("chief", { chiefOfStaff: true });
    const tako = make("tako", { chiefOfStaff: true, defaultBot: {} });
    expect(archivableChief([chief, scout], "chief")).toBe(chief);
    expect(archivableChief([chief], "chief"), "the last active bot stays").toBeUndefined();
    expect(archivableChief([tako, scout], "tako"), "the place's own Tako is never deleted or archived").toBeUndefined();
    expect(archivableChief([chief, scout], "scout"), "only a Chief is offered this").toBeUndefined();
    expect(botConfirmCopy("delete", "Chief", { chief: true }).body).toContain("Archive it instead to keep its chats");
    expect(botConfirmCopy("delete", "Chief", { chief: true }).body).toContain("This can't be undone.");
    expect(botConfirmCopy("delete", "Scout").body).not.toContain("Archive it instead");
    fixture.api.mockResolvedValue({ bot: { ...chief, hidden: true, chiefOfStaff: false } });
    await archive(chief, { bots: [chief, scout], selectedId: "scout", dispatch: fixture.dispatch });
    expect(fixture.api).toHaveBeenCalledWith("/api/bots/chief", { method: "PATCH", body: JSON.stringify({ hidden: true, chiefOfStaff: false }) });
  });
});
