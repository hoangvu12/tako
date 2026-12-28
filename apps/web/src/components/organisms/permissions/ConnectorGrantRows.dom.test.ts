// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";
import type { AppActionListing } from "../../../../../../packages/shared/connected-apps";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { SubPageContext } from "@/components/molecules/sub-page";
import { ConnectorGrantPage, ConnectorGrantRows } from "./ConnectorGrantRows";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api }));

let root: Root | null = null;
beforeEach(() => { forgetAnswers(); api.mockResolvedValue(ACTIONS); });
afterEach(() => {
  flushSync(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function mount(node: ReturnType<typeof createElement>, open = vi.fn()) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root!.render(createElement(SubPageContext.Provider, { value: { at: "grants", open, back: () => {} } }, node)));
  return { host, open };
}

const bot = (connectorTools?: Bot["connectorTools"]) => ({ id: "scout", name: "Scout", connectorTools }) as Bot;
const ACTIONS: AppActionListing[] = [
  { name: "gmail_search_mail", label: "Search email", about: "Finds email by words or sender.", effect: "read" },
  { name: "send_email", label: "Send email", about: "Sends an email.", effect: "write" },
  { name: "delete_email", label: "Delete email", about: "Deletes one email.", effect: "delete" },
];
const rows = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-sheet-row]")].map((row) => row.dataset.sheetRow);

describe("per-app tools as rows", () => {
  it("lists each connected app with what it may use, each opening its own page", () => {
    const patch = vi.fn();
    const { host, open } = mount(createElement(ConnectorGrantRows, { bot: bot({ gmail: { tools: ["send_email"] } } as Bot["connectorTools"]), patch, slugs: ["gmail", "slack"] }));
    expect(rows(host)).toEqual(["grant:gmail", "grant:slack", "grants-reset"]);
    expect(host.textContent).toContain("Tools: 1");
    expect(host.textContent).toContain("No tools");
    host.querySelector<HTMLButtonElement>('[data-sheet-row="grant:gmail"]')!.click();
    expect(open).toHaveBeenCalledWith("grant:gmail", "Gmail");
    host.querySelector<HTMLButtonElement>('[data-sheet-row="grants-reset"]')!.click();
    expect(patch).toHaveBeenCalledWith({ connectorTools: null });
  });

  it("says so when no app is connected, and offers no reset without a grants record", () => {
    const { host } = mount(createElement(ConnectorGrantRows, { bot: bot(), patch: vi.fn(), slugs: [] }));
    expect(host.textContent).toContain("No apps connected yet.");
    expect(rows(host)).toEqual([]);
  });

  it("an app's page checks its tools one by one", async () => {
    const patch = vi.fn();
    const { host } = mount(createElement(ConnectorGrantPage, { bot: bot({ gmail: { tools: ["gmail_search_mail"] } } as Bot["connectorTools"]), patch, slug: "gmail", slugs: ["gmail"] }));
    await vi.waitFor(() => expect(host.querySelector('[data-sheet-row="tool:send_email"]')).not.toBeNull());
    expect(host.querySelector('[data-sheet-row="tool:gmail_search_mail"]')!.getAttribute("aria-checked")).toBe("true");
    host.querySelector<HTMLButtonElement>('[data-sheet-row="tool:send_email"]')!.click();
    expect(patch).toHaveBeenLastCalledWith({ connectorTools: { gmail: { tools: ["gmail_search_mail", "send_email"] } } });
  });

  it("keeps an app closed when its saved actions are gone, says so, and lets the person pick again", async () => {
    const patch = vi.fn();
    const saved = bot({ notion: { tools: ["NOTION_CREATE_PAGE"] } } as Bot["connectorTools"]);
    const list = mount(createElement(ConnectorGrantRows, { bot: saved, patch, slugs: ["notion"] }));
    await vi.waitFor(() => expect(list.host.textContent).toContain("Pick again"));
    flushSync(() => root!.unmount());
    const { host } = mount(createElement(ConnectorGrantPage, { bot: saved, patch, slug: "notion", slugs: ["notion"] }));
    await vi.waitFor(() => expect(host.textContent).toContain("What you picked for Notion no longer exists"));
    expect(patch, "looking changes nothing").not.toHaveBeenCalled();
    expect([...host.querySelectorAll("[data-sheet-row^='tool:']")].map((row) => row.getAttribute("aria-checked"))).toEqual(["false", "false", "false"]);
    host.querySelector<HTMLButtonElement>('[data-sheet-row="grant-add-read"]')!.click();
    expect(patch).toHaveBeenLastCalledWith({ connectorTools: { notion: { tools: ["gmail_search_mail"] } } });
  });
});
