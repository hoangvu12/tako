// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({
  api: vi.fn(),
  bots: [] as Array<{ id: string; name: string; hidden?: boolean }>,
  servers: [] as Array<Record<string, unknown>>,
  test: { ok: true, tools: [{ name: "a" }, { name: "b" }], total: 12 } as Record<string, unknown>,
}));
vi.mock("@/state/store", () => ({
  api: fixture.api,
  useStore: () => ({ state: { bots: fixture.bots }, dispatch: vi.fn() }),
}));
vi.mock("@/lib/app-links", () => ({ openExternalLink: vi.fn(async () => {}) }));

import { forgetAnswers } from "@/state/server-data/kept-answers";
import { McpServersPanel } from "./McpServersPanel";
import { SWITCH_SETTLE_MS } from "./use-tool-servers-panel";

const ID = "id-7f3a9c2e1b.access";
const SECRET = "secret-9d8e7f6a5b4c3d2e1f";
const GATEWAY = `claude mcp add --transport http my-mcp https://mcp.example.com/route \\
  --header "CF-Access-Client-Id: $CF_ID" \\
  --header "CF-Access-Client-Secret: $CF_SECRET"`;

let host: HTMLDivElement;
let root: Root;
const LONGER_THAN_A_FEW_SAVES_IN_A_ROW_MS = 400;
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(LONGER_THAN_A_FEW_SAVES_IN_A_ROW_MS); });
const button = (label: string) => [...host.querySelectorAll("button")].find((element) => element.textContent?.trim() === label);
const click = async (label: string) => { await act(async () => button(label)!.click()); await settle(); };
const type = async (selector: string, value: string) => {
  const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
};
const calls = (method: string, path?: string) => fixture.api.mock.calls
  .filter(([url, init]) => ((init as RequestInit | undefined)?.method ?? "GET") === method && (!path || url === path))
  .map(([url, init]) => ({ url: url as string, body: (init as RequestInit | undefined)?.body ? JSON.parse(String((init as RequestInit).body)) : undefined }));

beforeEach(async () => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  forgetAnswers();
  setLocale("en");
  fixture.bots = [];
  fixture.servers = [];
  fixture.test = { ok: true, tools: [{ name: "a" }, { name: "b" }], total: 12 };
  fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (method === "GET" && path === "/api/mcp/servers") return { servers: fixture.servers, own: [] };
    if (method === "POST" && path === "/api/mcp/servers") {
      fixture.servers = [...fixture.servers, { name: body.name, type: body.type, url: body.url, headerKeys: Object.keys(body.headers ?? {}), enabled: false, ...(body.bot ? { bot: body.bot } : {}) }];
      return { servers: fixture.servers, own: [] };
    }
    if (method === "POST" && path.endsWith("/test")) return fixture.test;
    if (method === "PATCH") {
      const name = decodeURIComponent(path.split("/").at(-1)!);
      fixture.servers = fixture.servers.map((server) => server.name === name ? { ...server, enabled: body.enabled } : server);
      return { servers: fixture.servers, own: [] };
    }
    if (method === "PUT" && path.startsWith("/api/mcp/servers/")) {
      const name = decodeURIComponent(path.split("/").at(-1)!);
      fixture.servers = fixture.servers.map(({ bot, ...server }) => server.name === name
        ? { ...server, headerKeys: Object.keys(body.headers ?? {}), enabled: body.enabled, ...((body.bot === undefined ? bot : body.bot) ? { bot: body.bot ?? bot } : {}) }
        : { ...server, ...(bot ? { bot } : {}) });
      return { servers: fixture.servers, own: [] };
    }
    throw new Error(`unexpected ${method} ${path}`);
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(() => McpServersPanel())));
  await settle();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("Adding an MCP server from one paste box", () => {
  it("reads a pasted claude mcp add command, asks only for the two variables, then saves, connects and turns it on", async () => {
    await click("Add MCP server");
    expect(host.querySelector("[data-mcp-editor] input")).toBeNull();
    await type("textarea[aria-label='Server link or setup command']", GATEWAY);
    expect(host.textContent).toContain("Ready to add my-mcp (mcp.example.com).");
    expect(host.textContent).toContain("Paste the real value of CF_ID here: the command used a variable from your terminal.");
    expect(host.textContent).toContain("Paste the real value of CF_SECRET here: the command used a variable from your terminal.");
    expect([...host.querySelectorAll("[data-mcp-editor] input")].map((input) => [input.getAttribute("aria-label"), input.getAttribute("type")]))
      .toEqual([["CF-Access-Client-Id", "password"], ["CF-Access-Client-Secret", "password"]]);

    await click("Add");
    expect(host.querySelector("[data-mcp-editor] [role=alert]")?.textContent).toBe("Fill in CF-Access-Client-Id, or remove it.");
    expect(calls("POST", "/api/mcp/servers")).toEqual([]);

    await type("input[aria-label='CF-Access-Client-Id']", ID);
    await type("input[aria-label='CF-Access-Client-Secret']", SECRET);
    await click("Add");

    expect(calls("POST", "/api/mcp/servers")).toEqual([{ url: "/api/mcp/servers", body: {
      name: "my-mcp", type: "http", url: "https://mcp.example.com/route", headers: { "CF-Access-Client-Id": ID, "CF-Access-Client-Secret": SECRET },
    } }]);
    expect(calls("POST", "/api/mcp/servers/my-mcp/test")).toHaveLength(1);
    expect(calls("PATCH", "/api/mcp/servers/my-mcp")).toEqual([{ url: "/api/mcp/servers/my-mcp", body: { enabled: true } }]);
    expect(host.querySelector("[data-mcp-editor]")).toBeNull();
    expect(host.textContent).toContain("Connected: 12 tools");
    expect(host.querySelector('[role="switch"][aria-label="Turn my-mcp off"]')?.getAttribute("aria-checked")).toBe("true");
    expect(host.innerHTML).not.toContain(SECRET);
    expect(calls("PUT")).toEqual([]);
  });

  it("says a saved server it can't reach is saved but off, and why, and turns it on from Try again", async () => {
    fixture.test = { ok: false, error: "Could not reach this address. Check the URL and your network.", reason: "unreachable" };
    await click("Add MCP server");
    await type("textarea[aria-label='Server link or setup command']", "https://mcp.acme.example/mcp");
    await click("Add");
    expect(calls("POST", "/api/mcp/servers")[0]?.body).toEqual({ name: "acme", type: "http", url: "https://mcp.acme.example/mcp", headers: {} });
    expect(calls("PATCH")).toEqual([]);
    expect(host.textContent).toContain("Saved, but off: the test failed. Could not reach this address. Check the URL and your network. Your bots can use it once it's on.");
    expect(host.querySelector('[role="switch"][aria-label="Turn acme on"]')?.getAttribute("aria-checked")).toBe("false");
    expect(button("Fix the keys")).toBeUndefined();

    fixture.test = { ok: true, tools: [{ name: "search" }] };
    await click("Try again");
    expect(calls("PATCH", "/api/mcp/servers/acme")).toEqual([{ url: "/api/mcp/servers/acme", body: { enabled: true } }]);
    expect(host.textContent).toContain("Connected: 1 tool");
  });

  it("says which keys a gateway refused, by name only, and Fix the keys asks for just those values and tests again", async () => {
    fixture.test = { ok: false, error: "The server didn't accept the keys (HTTP 403). Check the header values.", reason: "keys", status: 403 };
    await click("Add MCP server");
    await type("textarea[aria-label='Server link or setup command']", GATEWAY);
    await type("input[aria-label='CF-Access-Client-Id']", ID);
    await type("input[aria-label='CF-Access-Client-Secret']", "wrong-secret-value");
    await click("Add");
    expect(host.textContent).toContain(
      "Saved, but off: the test failed. The server didn't accept the keys (HTTP 403). Check the values of CF-Access-Client-Id and CF-Access-Client-Secret. Your bots can use it once it's on.");
    expect(button("Try again")).toBeUndefined();
    expect(host.innerHTML).not.toContain("wrong-secret-value");
    expect(host.innerHTML).not.toContain(ID);

    await click("Fix the keys");
    const editor = host.querySelector("[data-mcp-editor]")!;
    expect(editor.textContent).toContain("Fix the keys for my-mcp");
    expect([...editor.querySelectorAll("input")].map((input) => [input.getAttribute("aria-label"), input.type, input.value, input.placeholder])).toEqual([
      ["CF-Access-Client-Id", "password", "", "Paste the new value"],
      ["CF-Access-Client-Secret", "password", "", "Paste the new value"],
    ]);
    expect(editor.querySelector("textarea")).toBeNull();

    fixture.test = { ok: true, tools: [{ name: "a" }], total: 12 };
    const previous = fixture.api.getMockImplementation()!;
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => init?.method === "PUT" ? { servers: fixture.servers, own: [] } : previous(path, init));
    await type("input[aria-label='CF-Access-Client-Secret']", SECRET);
    await click("Save");
    expect(calls("PUT", "/api/mcp/servers/my-mcp")[0]?.body).toEqual({
      type: "http", url: "https://mcp.example.com/route", headers: { "CF-Access-Client-Id": true, "CF-Access-Client-Secret": SECRET }, enabled: false,
    });
    expect(calls("POST", "/api/mcp/servers/my-mcp/test")).toHaveLength(2);
    expect(calls("PATCH", "/api/mcp/servers/my-mcp")).toEqual([{ url: "/api/mcp/servers/my-mcp", body: { enabled: true } }]);
    expect(host.textContent).toContain("Connected: 12 tools");
  });

  it("offers a key row to a server that refused without one, and no button for an error a retry can't fix", async () => {
    fixture.test = { ok: false, error: "The server didn't accept the keys (HTTP 401). Check the header values.", reason: "keys", status: 401 };
    await click("Add MCP server");
    await type("textarea[aria-label='Server link or setup command']", "https://mcp.acme.example/mcp");
    await click("Add");
    expect(host.textContent).toContain("The server didn't let it in (HTTP 401). It probably needs a key: add it with fix the keys.");
    await click("Fix the keys");
    expect([...host.querySelectorAll("[data-mcp-editor] input")].map((input) => input.getAttribute("aria-label"))).toEqual(["Header name", "Value"]);
    await click("Cancel");

    fixture.test = { ok: false, error: "The server did not return a valid MCP tools list." };
    await click("Test");
    expect(host.textContent).toContain("Couldn't connect, so it stays off. The server did not return a valid MCP tools list.");
    expect(button("Try again")).toBeUndefined();
    expect(button("Fix the keys")).toBeUndefined();
  });

  it("says plainly when the paste isn't a server, and keeps Add off", async () => {
    await click("Add MCP server");
    await type("textarea[aria-label='Server link or setup command']", "please help me connect my server");
    expect(host.querySelector("[data-mcp-editor] [role=alert]")?.textContent).toBe(
      "That doesn't look like a server link or a setup command. Check you copied all of it, or fill it in yourself under edit details.");
    expect(button("Add")?.disabled).toBe(true);
  });

  it("opens a saved server with its header names and no values, and keeps the saved ones on Save", async () => {
    fixture.servers = [{ name: "gate", type: "http", url: "https://mcp.example.com/route", headerKeys: ["CF-Access-Client-Id", "CF-Access-Client-Secret"], enabled: false }];
    fixture.api.mockImplementationOnce(async () => ({ servers: fixture.servers, own: [] }));
    await act(async () => button("Add MCP server")!.parentElement!.querySelector<HTMLButtonElement>("[aria-label='Refresh MCP servers']")!.click());
    await settle();
    const previous = fixture.api.getMockImplementation()!;
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => init?.method === "PUT" ? { servers: fixture.servers, own: [] } : previous(path, init));
    await act(async () => host.querySelector<HTMLButtonElement>("[aria-label='Edit gate']")!.click());
    await settle();
    const values = [...host.querySelectorAll<HTMLInputElement>("[data-mcp-editor] input[type=password]")];
    expect(values.map((input) => [input.getAttribute("aria-label"), input.value, input.placeholder])).toEqual([
      ["CF-Access-Client-Id", "", "Saved · leave blank to keep it"],
      ["CF-Access-Client-Secret", "", "Saved · leave blank to keep it"],
      [null, "", "Optional, for a confidential app"],
    ]);
    await type("input[aria-label='CF-Access-Client-Secret']", "rotated-secret");
    await click("Save");
    expect(calls("PUT", "/api/mcp/servers/gate")[0]?.body).toEqual({
      type: "http", url: "https://mcp.example.com/route", headers: { "CF-Access-Client-Id": true, "CF-Access-Client-Secret": "rotated-secret" }, enabled: false,
    });
    expect(calls("PATCH", "/api/mcp/servers/gate")).toEqual([{ url: "/api/mcp/servers/gate", body: { enabled: true } }]);
  });

  it("saves a new key typed over a saved one", async () => {
    await click("Add MCP server");
    await type("textarea[aria-label='Server link or setup command']", 'claude mcp add --transport http mail https://mail.example.com/mcp -H "Authorization: Bearer $MAIL_KEY"');
    await type("input[aria-label='Authorization']", "mail-key-12345");
    await click("Add");
    await act(async () => host.querySelector<HTMLButtonElement>("[aria-label='Edit mail']")!.click());
    await type("input[aria-label='Authorization']", "Bearer replacement-mail-key");
    await click("Save");

    expect(calls("PUT", "/api/mcp/servers/mail")[0]?.body.headers).toEqual({ Authorization: "Bearer replacement-mail-key" });
  });
});

describe("Keeping a server to one bot", () => {
  const picker = () => host.querySelector<HTMLButtonElement>('[data-mcp-bots] [role="combobox"]')!;
  const open = async () => {
    await act(async () => picker().click());
    await settle();
    return [...document.getElementById(picker().getAttribute("aria-controls")!)!.querySelectorAll<HTMLElement>('[role="option"]')];
  };
  const choose = async (name: string) => {
    const option = (await open()).find((one) => one.textContent === name)!;
    await act(async () => option.click());
    await settle();
  };

  it("adds a server for the one bot chosen, says so on its row, and an edit gives it back to every bot", async () => {
    fixture.bots = [{ id: "frost", name: "Frost Context" }, { id: "lead", name: "Frost Lead" }, { id: "ghost", name: "Ghost", hidden: true }];
    await click("Add MCP server");
    await type("textarea[aria-label='Server link or setup command']", "https://mcp.example.com/mcp");
    expect((await open()).map((option) => option.textContent)).toEqual(["Every bot", "Only Frost Context", "Only Frost Lead"]);
    await act(async () => picker().click());
    await choose("Only Frost Context");
    await click("Add");

    expect(calls("POST", "/api/mcp/servers")[0]?.body).toMatchObject({ url: "https://mcp.example.com/mcp", bot: "frost" });
    expect(host.querySelector("[data-mcp-own-bot]")?.textContent).toContain("Only for Frost Context");

    const name = String(fixture.servers[0]!.name);
    await act(async () => host.querySelector<HTMLButtonElement>(`[aria-label='Edit ${name}']`)!.click());
    await settle();
    expect(picker().textContent).toBe("Only Frost Context");
    await click("Save");
    expect(calls("PUT", `/api/mcp/servers/${name}`)[0]?.body, "an edit that leaves the choice alone sends none").not.toHaveProperty("bot");
    expect(host.querySelector("[data-mcp-own-bot]")?.textContent).toContain("Only for Frost Context");

    await act(async () => host.querySelector<HTMLButtonElement>(`[aria-label='Edit ${name}']`)!.click());
    await settle();
    await choose("Every bot");
    await click("Save");
    expect(calls("PUT", `/api/mcp/servers/${name}`)[1]?.body).toMatchObject({ bot: null });
    expect(host.querySelector("[data-mcp-own-bot]")).toBeNull();
  });
});

describe("A saved server's switch", () => {
  it("tests a switched-off server before turning it on, and keeps it off with the reason when it can't connect", async () => {
    fixture.servers = [{ name: "companies-house", type: "http", url: "https://mcp.companies-house.example/mcp", headerKeys: [], enabled: false }];
    fixture.test = { ok: false, error: "Could not reach this address. Check the URL and your network.", reason: "unreachable" };
    await act(async () => host.querySelector<HTMLButtonElement>("[aria-label='Refresh MCP servers']")!.click());
    await settle();
    await act(async () => host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Turn companies-house on"]')!.click());
    await settle();

    expect(calls("POST", "/api/mcp/servers/companies-house/test")).toHaveLength(1);
    expect(calls("PATCH"), "a server that can't connect is never switched on").toEqual([]);
    expect(host.querySelector('[role="switch"][aria-label="Turn companies-house on"]')?.getAttribute("aria-checked")).toBe("false");
    expect(host.textContent).toContain("Couldn't connect, so it stays off. Could not reach this address.");
    expect(host.textContent).not.toContain("companies-house is now on");

    fixture.test = { ok: true, tools: [{ name: "search" }] };
    await act(async () => host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Turn companies-house on"]')!.click());
    await settle();
    expect(calls("PATCH", "/api/mcp/servers/companies-house")).toEqual([{ url: "/api/mcp/servers/companies-house", body: { enabled: true } }]);
    expect(host.querySelector('[role="switch"][aria-label="Turn companies-house off"]')?.getAttribute("aria-checked")).toBe("true");
    expect(host.textContent).toContain("Connected: 1 tool");
  });

  it("says it's off until it passes a test while that test runs", async () => {
    let answer: (result: Record<string, unknown>) => void = () => {};
    const previous = fixture.api.getMockImplementation()!;
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => init?.method === "POST" && path.endsWith("/test")
      ? new Promise((resolve) => { answer = resolve; }) : previous(path, init));
    await click("Add MCP server");
    await type("textarea[aria-label='Server link or setup command']", "https://mcp.acme.example/mcp");
    await click("Add");
    expect(host.querySelector("[data-mcp-testing]")?.textContent?.trim()).toBe("Off until it passes a test: testing it now.");
    await act(async () => answer({ ok: true, tools: [{ name: "search" }] }));
    await settle();
    expect(host.querySelector("[data-mcp-testing]")).toBeNull();
    expect(host.textContent).toContain("Connected: 1 tool");
  });

  it("holds only the server whose test hangs: the others stay usable and visibly on, and Cancel ends the wait", async () => {
    await click("Add MCP server");
    await type("textarea[aria-label='Server link or setup command']", "https://mcp.notes.example/mcp");
    await click("Add");
    let signal: AbortSignal | undefined;
    const previous = fixture.api.getMockImplementation()!;
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST" && path === "/api/mcp/servers/slow/test") {
        signal = init.signal ?? undefined;
        return new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
      }
      return previous(path, init);
    });
    await click("Add MCP server");
    await type("textarea[aria-label='Server link or setup command']", "https://mcp.slow.example/mcp");
    await click("Add");
    const notesSwitch = host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Turn notes off"]')!;
    expect(notesSwitch.disabled, "a healthy server's switch is not greyed out").toBe(false);
    expect(notesSwitch.getAttribute("aria-checked")).toBe("true");
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Edit notes"]')!.disabled).toBe(false);
    expect(button("Add MCP server")!.disabled, "another server can still be added").toBe(false);
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Edit slow"]')!.disabled, "the server under test is held").toBe(true);
    expect(host.querySelector("[data-mcp-testing]")?.textContent?.trim()).toBe("Off until it passes a test: testing it now.");
    await click("Cancel");
    expect(signal?.aborted, "the test request is stopped").toBe(true);
    expect(host.querySelector("[data-mcp-testing]")).toBeNull();
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Edit slow"]')!.disabled).toBe(false);
    expect(host.querySelector('[role="switch"][aria-label="Turn slow on"]')?.getAttribute("aria-checked")).toBe("false");
    expect(calls("PATCH", "/api/mcp/servers/slow"), "a cancelled test never switches it on").toEqual([]);
  });

  it("keeps a server a passing test just switched on, on, when a click lands right after", async () => {
    const now = vi.spyOn(Date, "now");
    try {
      now.mockReturnValue(1_000_000);
      await click("Add MCP server");
      await type("textarea[aria-label='Server link or setup command']", "https://mcp.acme.example/mcp");
      await click("Add");
      expect(calls("PATCH", "/api/mcp/servers/acme")).toEqual([{ url: "/api/mcp/servers/acme", body: { enabled: true } }]);
      now.mockReturnValue(1_000_900);
      await act(async () => host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Turn acme off"]')!.click());
      await settle();
      expect(calls("PATCH", "/api/mcp/servers/acme"), "never switched straight back off").toHaveLength(1);
      expect(host.querySelector('[role="switch"][aria-label="Turn acme off"]')?.getAttribute("aria-checked")).toBe("true");
      expect(host.textContent).toContain("acme is on: it passed its test a moment ago.");
      now.mockReturnValue(1_000_000 + SWITCH_SETTLE_MS + 1);
      await act(async () => host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Turn acme off"]')!.click());
      await settle();
      expect(calls("PATCH", "/api/mcp/servers/acme").at(-1)).toEqual({ url: "/api/mcp/servers/acme", body: { enabled: false } });
      expect(host.querySelector('[role="switch"][aria-label="Turn acme on"]')?.getAttribute("aria-checked")).toBe("false");
    } finally {
      now.mockRestore();
    }
  });
});
