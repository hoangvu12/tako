// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Bot } from "@/state/store";

vi.mock("@/components/organisms/app-frame/DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({}),
}));

import { ArchivedBotRow, archivedDeleteAllCopy } from "./ArchivedBotsPanel";

const waffle = (): Bot => ({
  id: "waffle",
  threadId: "thread-waffle",
  name: "Waffle",
  title: "Archived baker",
  description: "",
  notifications: true,
  color: "green",
  unread: false,
  hidden: true,
  modelSelection: { instanceId: "claude", model: "test" },
  messages: [],
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const row = (state: { deleting: boolean; disabled: boolean }) => {
  const onRestore = vi.fn(), onDelete = vi.fn();
  act(() => root.render(createElement(ArchivedBotRow, { bot: waffle(), restoring: false, ...state, onRestore, onDelete })));
  const [restore, remove] = [...host.querySelectorAll("button")];
  return { restore: restore!, remove: remove!, onRestore, onDelete };
};

describe("ArchivedBotRow", () => {
  it("offers Restore and a permanent Delete next to each archived bot", () => {
    const { restore, remove, onRestore, onDelete } = row({ deleting: false, disabled: false });
    expect(restore.textContent).toBe("Restore");
    expect(remove.getAttribute("aria-label")).toBe("Delete Waffle");
    act(() => restore.click());
    expect(onRestore).toHaveBeenCalledOnce();
    expect(onDelete).not.toHaveBeenCalled();
    act(() => remove.click());
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it("spells out that Delete all permanently removes every archived bot", () => {
    const copy = archivedDeleteAllCopy([waffle()]);
    expect(copy.title).toBe("Delete all archived bots?");
    expect(copy.body).toMatch(/^To be deleted: Waffle\. .*can't be undone/i);
    expect(copy.confirmLabel).toBe("Delete all");
    expect(copy.tone).toBe("danger");
  });

  it("locks restore and delete while a deletion is in flight", () => {
    const { restore, remove, onRestore, onDelete } = row({ deleting: true, disabled: false });
    act(() => { restore.click(); remove.click(); });
    expect(onRestore).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });
});
