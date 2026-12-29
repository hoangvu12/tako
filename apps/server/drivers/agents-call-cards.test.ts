import { describe, expect, it, vi } from "vite-plus/test";

import { callTool, type ToolCallContext } from "./agents-call.ts";
import { availableTools, type CatalogProfile } from "./agents-catalog.ts";
import type { HarnessClient } from "./agents-client.ts";

const PROFILE: CatalogProfile = { skillAuthoring: false, voiceNotes: false, chief: false, botId: "bot-scout" };

function harness(answer: { ok: boolean; status: number; body: Record<string, unknown> } = { ok: true, status: 201, body: { messageId: "m42" } }) {
  const api = vi.fn<HarnessClient["api"]>(async () => ({}));
  const apiResponse = vi.fn<HarnessClient["apiResponse"]>(async () => answer);
  const context: ToolCallContext = { botId: "bot-scout", threadId: "thread-scout", depth: 0, externalRuntime: false, client: { api, apiResponse } };
  return { api, apiResponse, context };
}

describe("the chat-app tools", () => {
  it("keep show_html's definition under 12 KB", () => {
    expect(Buffer.byteLength(JSON.stringify(availableTools(PROFILE).find((tool) => tool.name === "show_html")))).toBeLessThan(12 * 1024);
  });

  it("show_html posts the page and tells the model how to change it", async () => {
    const { apiResponse, context } = harness({ ok: true, status: 201, body: { messageId: "m9" } });
    const result = await callTool("show_html", { html: "<p>hi</p>", title: "Hi", height: 200, fallback_text: "Hi", extra: true }, context);
    expect(apiResponse).toHaveBeenCalledWith("/api/internal/options-card", {
      method: "POST",
      body: JSON.stringify({ tool: "show_html", html: "<p>hi</p>", title: "Hi", height: 200, fallback_text: "Hi" }),
    });
    expect(result).toEqual({ text: "Shown as app m9. To change it, call show_html again with app_id \"m9\"." });
  });

  it("passes frameless on to the page, for a new page and an update", async () => {
    const { apiResponse, context } = harness({ ok: true, status: 201, body: { messageId: "m9" } });
    await callTool("show_html", { html: "<p>hi</p>", title: "Hi", frameless: true }, context);
    expect(apiResponse).toHaveBeenLastCalledWith("/api/internal/options-card", {
      method: "POST", body: JSON.stringify({ tool: "show_html", html: "<p>hi</p>", title: "Hi", frameless: true }),
    });
    await callTool("show_html", { app_id: "m9", html: "<p>hi</p>", frameless: false }, context);
    expect(JSON.parse(apiResponse.mock.lastCall![1]!.body as string)).toMatchObject({ app_id: "m9", frameless: false });
  });

  it("passes fallback_text on when a page is replaced, as when it is shown", async () => {
    const { apiResponse, context } = harness({ ok: true, status: 201, body: { messageId: "m9" } });
    await callTool("show_html", { app_id: "m9", html: "<p>October</p>", fallback_text: "Hours with October added." }, context);
    expect(JSON.parse(apiResponse.mock.lastCall![1]!.body as string)).toEqual({
      tool: "update_html", app_id: "m9", html: "<p>October</p>", fallback_text: "Hours with October added.",
    });
  });

  it("gives the model the picture, the problems and the way on when it checks a page", async () => {
    const at = { problems: [], tooWide: [], followsWindow: false, stillLoading: false };
    const look = { ok: true, picture: "cGljdHVyZQ==", seen: [
      { ...at, width: 560, scheme: "dark", height: 700, problems: [{ kind: "script", text: "x is not defined (line 4)" }] },
      { ...at, width: 240, scheme: "light", height: 820, tooWide: [{ what: "<table>", over: 90 }] },
    ] };
    const { apiResponse, context } = harness({ ok: true, status: 200, body: { pageId: "page_1", look } });
    const checked = await callTool("show_html", { check: true, html: "<p>hi</p>", title: "Hi" }, context);
    expect(JSON.parse(apiResponse.mock.lastCall![1]!.body as string)).toMatchObject({ tool: "show_html", check: true, html: "<p>hi</p>" });
    expect(checked.images).toEqual([{ type: "image", mimeType: "image/png", data: "cGljdHVyZQ==" }]);
    for (const words of ["has not seen", "content 700 px high", "<table> is 90 px too wide", "Script error: x is not defined (line 4)", 'page_id "page_1"']) expect(checked.text).toContain(words);
    const without = harness({ ok: true, status: 200, body: { pageId: "page_2", look: { ok: false, why: "this computer has no browser that Tako can use" } } });
    const unchecked = await callTool("show_html", { check: true, app_id: "m9", edits: [{ old: "a", new: "b" }] }, without.context);
    expect(unchecked).toEqual({ text: 'Not checked: this computer has no browser that Tako can use. The person has not seen the page. To show it, call show_html with page_id "page_2" and app_id "m9"; to repair it, send page_id, edits and check again.' });
  });

  it("says when something in the page was masked as a secret", async () => {
    const { context } = harness({ ok: true, status: 201, body: { messageId: "m9", masked: true } });
    expect((await callTool("show_html", { html: "<p>hi</p>", title: "Hi" }, context)).text).toContain("masked before it was stored");
  });

  it("checks the page before any round trip, and hands a refusal to the model", async () => {
    const { apiResponse, context } = harness();
    expect(await callTool("show_html", { title: "Hi" }, context)).toMatchObject({ isError: true, text: expect.stringMatching(/^html:/) });
    expect(await callTool("show_html", { html: "x".repeat(262_145), title: "Hi" }, context)).toMatchObject({ isError: true });
    expect(await callTool("update_html", { html: "<p>x</p>" }, context)).toEqual({ text: "app_id: is required, the id show_html returned.", isError: true });
    expect(apiResponse).not.toHaveBeenCalled();
    const refusing = harness({ ok: false, status: 409, body: { error: "This turn has ended." } });
    expect(await callTool("show_html", { html: "<p>x</p>", title: "x" }, refusing.context)).toEqual({ text: "This turn has ended.", isError: true });
    const silent = harness({ ok: false, status: 500, body: {} });
    expect(await callTool("update_html", { app_id: "m1", html: "<p>x</p>" }, silent.context)).toEqual({ text: "Could not update that page.", isError: true });
  });

  it("passes a jsx page on as jsx, never as html, and refuses both at once before any round trip", async () => {
    const { apiResponse, context } = harness({ ok: true, status: 201, body: { messageId: "m9" } });
    const jsx = "export default function Page() { return <p>hi</p>; }";
    await callTool("show_html", { jsx, title: "Hi" }, context);
    expect(apiResponse).toHaveBeenLastCalledWith("/api/internal/options-card", { method: "POST", body: JSON.stringify({ tool: "show_html", jsx, title: "Hi" }) });
    await callTool("update_html", { app_id: "m9", jsx }, context);
    expect(apiResponse).toHaveBeenLastCalledWith("/api/internal/options-card", { method: "POST", body: JSON.stringify({ tool: "update_html", app_id: "m9", jsx }) });
    await callTool("show_html", { path: "site", title: "Site" }, context);
    expect(apiResponse).toHaveBeenLastCalledWith("/api/internal/options-card", { method: "POST", body: JSON.stringify({ tool: "show_html", path: "site", title: "Site" }) });
    expect(apiResponse).toHaveBeenCalledTimes(3);
    expect(await callTool("show_html", { path: "site", html: "<p>x</p>", title: "Hi" }, context)).toEqual({ text: "Send one of html, jsx, path or page_id.", isError: true });
    expect(await callTool("show_html", { jsx, html: "<p>x</p>", title: "Hi" }, context)).toEqual({ text: "Send one of html, jsx, path or page_id.", isError: true });
    expect(await callTool("show_html", { jsx: "const x = 1;", title: "Hi" }, context)).toEqual({ text: "jsx: needs `export default` of the page's component.", isError: true });
    expect(apiResponse).toHaveBeenCalledTimes(3);
  });

  it("update_html names the page it replaced", async () => {
    const { apiResponse, context } = harness({ ok: true, status: 201, body: { messageId: "m1" } });
    expect(await callTool("update_html", { app_id: "m1", html: "<p>x</p>", title: "New", height: 400 }, context)).toEqual({ text: "Updated app m1." });
    expect(apiResponse).toHaveBeenCalledWith("/api/internal/options-card", { method: "POST", body: JSON.stringify({ tool: "update_html", app_id: "m1", html: "<p>x</p>", title: "New" }) });
  });
});

describe("show_ui", () => {
  const messages = [
    { version: "1.0", createSurface: { surfaceId: "pick", catalogId: "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json" } },
    { version: "1.0", updateComponents: { surfaceId: "pick", components: [
      { id: "root", component: "Button", child: "label", action: { event: { name: "pick" } } },
      { id: "label", component: "Text", text: "Pick" },
    ] } },
  ];

  it("posts the messages as the model wrote them and returns the card id and version", async () => {
    const { apiResponse, context } = harness({ ok: true, status: 201, body: { messageId: "m9", version: 1 } });
    const result = await callTool("show_ui", { messages }, context);
    expect(apiResponse).toHaveBeenCalledWith("/api/internal/options-card", { method: "POST", body: JSON.stringify({ tool: "show_ui", messages }) });
    expect(result.isError).toBeUndefined();
    expect(result.text).toMatch(/^Shown as UI card m9, version 1\. /);
  });

  it("says so when something on the card was masked as a secret", async () => {
    const { context } = harness({ ok: true, status: 201, body: { messageId: "m9", version: 1, masked: true } });
    expect((await callTool("show_ui", { messages }, context)).text).toContain("masked before it was stored");
  });

  it("returns the validator's sentence without calling the harness", async () => {
    const { apiResponse, context } = harness();
    expect(await callTool("show_ui", { messages: [messages[0]] }, context)).toEqual({ text: 'no component has id "root"; the card is drawn from it.', isError: true });
    expect(apiResponse).not.toHaveBeenCalled();
  });

  it("sends an update with its card_id to the harness to check against the stored card, and returns the new version", async () => {
    const change = [{ version: "1.0", updateComponents: { surfaceId: "pick", components: [{ id: "label", component: "Text", text: "Pick this" }] } }];
    const { apiResponse, context } = harness({ ok: true, status: 201, body: { messageId: "m9", version: 2 } });
    const result = await callTool("show_ui", { card_id: "m9", messages: change }, context);
    expect(apiResponse).toHaveBeenCalledWith("/api/internal/options-card", { method: "POST", body: JSON.stringify({ tool: "show_ui", messages: change, card_id: "m9" }) });
    expect(result.text).toMatch(/^Updated UI card m9, version 2\. /);
  });

  it("tells the model a finished card is read-only and a deleted one is gone", async () => {
    const done = harness({ ok: true, status: 201, body: { messageId: "m9", version: 3 } });
    expect((await callTool("show_ui", { card_id: "m9", done: true, messages: [] }, done.context)).text).toBe("UI card m9 is done at version 3: read-only now, and it can no longer change.");
    expect(done.apiResponse).toHaveBeenCalledWith("/api/internal/options-card", { method: "POST", body: JSON.stringify({ tool: "show_ui", messages: [], card_id: "m9", done: true }) });
    const deleted = harness({ ok: true, status: 201, body: { messageId: "m9", version: 4, deleted: true } });
    expect((await callTool("show_ui", { card_id: "m9", messages: [{ version: "1.0", deleteSurface: { surfaceId: "pick" } }] }, deleted.context)).text).toBe("UI card m9 is removed from the chat.");
  });

  it("hands the harness's refusal to the model as an error", async () => {
    const refusing = harness({ ok: false, status: 409, body: { error: "This turn has ended." } });
    expect(await callTool("show_ui", { messages }, refusing.context)).toEqual({ text: "This turn has ended.", isError: true });
  });
});
