// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Toasts } from "@/components/molecules/Toasts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { AppActionListing, AppListing, AppSignIn, ConnectedAccount } from "../../../../../../packages/shared/connected-apps";
import type { OnePasswordStatus } from "../../../../../../packages/shared/logins";

const fixture = vi.hoisted(() => ({
  api: vi.fn(),
  dispatch: vi.fn(),
  bots: [] as Array<Record<string, unknown>>,
  accounts: [] as unknown[],
  onePassword: { connected: false } as OnePasswordStatus,
  loginsDown: false,
  mcpServers: [] as Array<{ name: string; enabled: boolean; type?: string; url?: string; headerKeys?: string[] }> | null,
}));

vi.mock("@/state/store", async (original) => {
  const store = await original<typeof import("@/state/store")>();
  return { ...store, api: fixture.api, useStore: () => ({ state: { ...store.initialState, bots: fixture.bots, instances: [{ instanceId: "claude", capabilities: { appsMcp: true } }], config: { ...store.initialState.config, features: {} } }, dispatch: fixture.dispatch }) };
});
vi.mock("./McpServersPanel", () => ({ McpServersPanel: () => null }));
vi.mock("./XCard", () => ({ XCard: () => null }));
vi.mock("./EmailCard", () => ({ EmailCard: () => null }));

import { ConnectAppsWindow } from "./ConnectAppsWindow";
import { markConnectAppsReturn } from "@/components/organisms/onboarding/SidebarTemplates";
import { ApiError } from "@/state/api";
import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { cancelAppSignIn } from "@/lib/app-sign-in";
import { LIST_CHANGED_FRAME } from "../../../../../../packages/shared/list-changes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listing = (id: string, label: string, category: string, patch: Partial<AppListing> = {}): AppListing =>
  ({ id, label, about: `${label} things`, categories: [category], logo: `https://logos.example/${id}.png`, ways: [{ kind: "sign-in", fields: [] }], actions: 2, ...patch });
const APPS: AppListing[] = [
  listing("slack", "Slack", "communication"), listing("outlook", "Outlook", "communication"), listing("asana", "Asana", "productivity"),
  listing("linear", "Linear", "developer tools"), listing("figma", "Figma", "design"), listing("stripe", "Stripe", "finance"),
  listing("attio", "Attio", "sales and crm", { about: "A CRM built for you", actions: 16, ways: [{ kind: "key", help: "Open [your keys](https://app.attio.com/keys).", fields: [
    { name: "workspace", label: "Workspace", kind: "text", required: true },
    { name: "token", label: "Access token", kind: "secret", required: true },
    { name: "limit", label: "Page size", kind: "number", required: false },
  ] }] }),
  listing("hackernews", "Hacker News", "other", { ways: [{ kind: "none" }] }),
  listing("zendesk", "Zendesk", "customer support", { ways: [{ kind: "sign-in", fields: [{ name: "subdomain", label: "Subdomain", kind: "text", required: true }] }] }),
  listing("imap", "IMAP", "communication", { ways: [{ kind: "key", fields: [{ name: "host", label: "Host", kind: "text", required: true }] }] }),
  listing("jira", "Jira", "productivity", { ways: [{ kind: "key", fields: [{ name: "token", label: "API token", kind: "secret", required: true }] }] }),
];
const GOOGLE_APPS = [["gmail", "Gmail"], ["googlecalendar", "Google Calendar"], ["googledrive", "Google Drive"]].map(([id, label]) =>
  listing(id!, label!, "productivity", { signInCompany: { name: "Google", ticked: true } }));
const ACTIONS: Record<string, AppActionListing[]> = {
  slack: [
    { name: "send_message", label: "Send a message", about: "", effect: "write" },
    { name: "find_user", label: "Find a person", about: "", effect: "read" },
    { name: "delete_message", label: "Delete a message", about: "", effect: "delete" },
  ],
  attio: Array.from({ length: 16 }, (_, index) => ({ name: `find_${index + 1}`, label: `Find thing ${index + 1}`, about: "", effect: "read" })),
};
const account = (id: string, app: string, patch: Partial<ConnectedAccount> = {}): ConnectedAccount => ({ id, app, label: "Work", way: "sign-in", connectedAt: 1, ...patch });
const SLACK = account("acc_1", "slack", { label: "Acme", identity: "ada@acme.test" });
const STRIPE_SERVER = { id: "stripe_mcp", source: "remote-mcp", label: "Stripe", description: "Payments", categories: ["finance"], domain: "stripe.com", logo: null, url: "https://mcp.stripe.com", auth: "oauth" };
const RETURN_PAGE = "https://secrets.activepieces.com";

const home = {
  answer: { status: "waiting" } as AppSignIn,
  offline: false,
  moreApps: [] as AppListing[],
  choices: { defaults: {} as Record<string, string>, bots: {} as Record<string, Record<string, string>> },
  sent: [] as Array<{ path: string; body: Record<string, unknown> }>,
  connect(app: string, patch: Partial<ConnectedAccount> = {}) {
    const next = account(`acc_${app}`, app, patch);
    fixture.accounts = [...(fixture.accounts as ConnectedAccount[]).filter((one) => one.id !== next.id), next];
    return next;
  },
};
async function serve(path: string, init?: RequestInit): Promise<unknown> {
  const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
  if (init?.method && init.method !== "GET") home.sent.push({ path: `${init.method} ${path}`, body });
  const signIn = /^\/api\/connectors\/apps\/(\w+)\/sign-in$/.exec(path)?.[1];
  if (signIn) return { handle: "h1", url: `https://login.example/${signIn}`, page: "/api/connectors/sign-in-page/s1" };
  if (path === "/api/connectors/sign-ins/h1") {
    if (typeof body.address === "string" && !body.address.includes("code=")) throw new ApiError("That address has no sign-in in it.", 400, { error: "That address has no sign-in in it." });
    if (body.code || body.address) home.answer = { status: "connected", accounts: [home.connect("asana")], notAllowed: [] };
    return home.answer;
  }
  const key = /^\/api\/connectors\/apps\/(\w+)\/key$/.exec(path)?.[1];
  if (key) {
    if ((body.values as Record<string, unknown>).token === "wrong") throw new ApiError("Attio didn't accept that key.", 400, { error: "Attio didn't accept that key." });
    return { account: home.connect(key, { way: "key" }) };
  }
  const actions = /^\/api\/connectors\/apps\/(\w+)\/actions$/.exec(path)?.[1];
  if (actions) return ACTIONS[actions] ?? [];
  if (path === "/api/logins") {
    if (fixture.loginsDown) throw new Error("no answer");
    return { logins: [], onePassword: fixture.onePassword };
  }
  if (path === "/api/home") return { home: null, reachable: true, devices: [] };
  if (path === "/api/connectors/apps") return [...APPS, ...home.moreApps];
  if (path === "/api/connectors/accounts") {
    if (home.offline) throw new ApiError("Home is offline", 503, { error: "Home is offline", code: "home_offline" });
    return { accounts: fixture.accounts };
  }
  if (path.startsWith("/api/connectors/accounts/")) {
    fixture.accounts = (fixture.accounts as ConnectedAccount[]).filter((one) => !path.endsWith(one.id));
    home.choices = { ...home.choices, bots: Object.fromEntries(Object.entries(home.choices.bots).map(([bot, picks]) => [bot, Object.fromEntries(Object.entries(picks).filter(([, id]) => !path.endsWith(id)))])) };
    return { accounts: fixture.accounts };
  }
  if (path === "/api/connectors/account-choices") return home.choices;
  const choice = /^\/api\/connectors\/(\w+)\/account-choice$/.exec(path)?.[1];
  if (choice) {
    const picked: Record<string, string> = body.accountId ? { [choice]: String(body.accountId) } : {};
    if (body.botId) home.choices = { ...home.choices, bots: { ...home.choices.bots, [String(body.botId)]: picked } };
    else home.choices = { ...home.choices, defaults: picked };
    return home.choices;
  }
  if (path === "/api/email") return { state: "signed-out", accounts: [] };
  if (path === "/api/app-tokens") return { accounts: [], native: { github: false, notion: false, linear: false, googledrive: false, dropbox: false } };
  if (path === "/api/connectors/directory") return { apps: [STRIPE_SERVER] };
  if (path === "/api/mcp/servers") return fixture.mcpServers ? { servers: fixture.mcpServers, own: [] } : new Promise(() => {});
  return {};
}

const popup = { closed: false, at: [] as string[], close() { popup.closed = true; }, location: { replace: (url: string) => { popup.at.push(url); } } };

let root: Root;
let onClose: ReturnType<typeof vi.fn<() => void>>;
let nonce = 0;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const shownText = (element: Element) => [...element.querySelectorAll("span:not([aria-hidden])")].map((span) => span.textContent).join("") || element.textContent;
const button = (name: string, within: ParentNode = dialog()) => [...within.querySelectorAll<HTMLButtonElement>("button")].find((element) => element.textContent?.trim() === name || element.getAttribute("aria-label") === name || shownText(element) === name);
const titles = () => [...dialog().querySelectorAll("section h3")].map((heading) => heading.textContent);
const headings = () => [...dialog().querySelectorAll("h1, h2")].map((heading) => heading.textContent);
const appRow = (id: string) => dialog().querySelector<HTMLElement>(`[data-app-row="${id}"]`)!;
const listedApps = () => [...dialog().querySelectorAll<HTMLElement>("[data-app-row]")].map((row) => row.dataset.appRow);
const sideItem = (name: string) => [...dialog().querySelectorAll<HTMLButtonElement>("nav button")].find((item) => item.querySelector("span")?.textContent === name)!;
const goTo = async (name: string) => { await act(async () => { sideItem(name).click(); }); };
const searchField = () => dialog().querySelector<HTMLInputElement>('input[type="search"]')!;
const key = (target: Element, name: string) => act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })); });
const picker = (name: string) => dialog().querySelector<HTMLButtonElement>(`[role="combobox"][aria-label="${name}"]`)!;
const choose = async (name: string, option: string) => {
  await act(async () => { picker(name).click(); });
  const list = document.getElementById(picker(name).getAttribute("aria-controls")!)!;
  const found = [...list.querySelectorAll<HTMLElement>('[role="option"]')].find((one) => one.textContent === option)!;
  await act(async () => { found.click(); });
  await flush();
};
const ONE_SAVE_AND_ITS_LIST_MS = 60;
const flush = () => act(async () => { if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(ONE_SAVE_AND_ITS_LIST_MS); else await new Promise((resolve) => setTimeout(resolve, ONE_SAVE_AND_ITS_LIST_MS)); });
const press = async (name: string, within?: ParentNode) => {
  const found = button(name, within);
  if (!found) throw new Error(`no "${name}" button in: ${dialog().textContent}`);
  await act(async () => { found.click(); });
  await flush();
};
const type = async (field: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const labelled = (name: string) => {
  const label = [...dialog().querySelectorAll("label")].find((one) => one.textContent === name);
  if (!label) throw new Error(`no field "${name}" in: ${dialog().textContent}`);
  return document.getElementById(label.htmlFor) as HTMLInputElement;
};
const unfold = async (name: string) => {
  await act(async () => { [...dialog().querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find((one) => one.textContent?.startsWith(name))!.click(); });
};
const alerts = () => [...dialog().querySelectorAll('[role="alert"]')].map((line) => line.textContent).filter(Boolean);
const open = async (page: Parameters<typeof ConnectAppsWindow>[0]["page"]) => {
  act(() => root.unmount());
  forgetAnswers();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await draw(page);
};
const draw = async (page: Parameters<typeof ConnectAppsWindow>[0]["page"]) => {
  await act(async () => { root.render(createElement(Fragment, null, createElement(ConnectAppsWindow, { page, nonce: ++nonce, onClose, onTemplates: vi.fn() }), createElement(Toasts))); });
  await flush();
};
const connectedAppsChanged = () => publishLiveFrame({ kind: LIST_CHANGED_FRAME, list: "connected-apps" });
const comeBack = async () => { await act(async () => { window.dispatchEvent(new Event("focus")); }); await flush(); };
const comeBackWith = (code: string, from: { origin?: string; source?: unknown } = {}) => act(async () => {
  const event = new MessageEvent("message", { data: { code } });
  Object.defineProperties(event, { origin: { value: from.origin ?? RETURN_PAGE }, source: { value: from.source ?? popup } });
  window.dispatchEvent(event);
});

beforeEach(async () => {
  forgetAnswers();
  fixture.dispatch.mockReset();
  fixture.api.mockReset();
  fixture.api.mockImplementation(serve);
  fixture.accounts = [SLACK];
  fixture.bots = [];
  fixture.onePassword = { connected: false };
  fixture.loginsDown = false;
  Object.assign(home, { answer: { status: "waiting" }, offline: false, moreApps: [], choices: { defaults: {}, bots: {} }, sent: [] });
  Object.assign(popup, { closed: false, at: [] });
  vi.stubGlobal("open", () => popup);
  onClose = vi.fn<() => void>();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await open({ kind: "home" });
});

afterEach(() => {
  act(() => cancelAppSignIn());
  fixture.mcpServers = [];
  act(() => root.unmount());
  delete document.documentElement.dataset.mobileApp;
  document.body.innerHTML = "";
});

describe("the Connect Apps window", () => {
  it("connects several apps of one company with one sign-in, and a row says when its app was not allowed", async () => {
    home.moreApps = GOOGLE_APPS;
    await open({ kind: "home" });
    await type(searchField(), "g");
    await flush();
    await press("Connect", appRow("gmail"));
    const choice = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((one) => one.querySelector('[role="checkbox"]'))!;
    await press("Connect 3 apps", choice);
    expect(home.sent.find(({ path }) => path === "POST /api/connectors/apps/gmail/sign-in")?.body).toEqual({ also: ["googlecalendar", "googledrive"] });
    home.answer = { status: "connected", accounts: [home.connect("gmail")], notAllowed: ["googlecalendar", "googledrive"] };
    await comeBack();
    await press("Back");
    await vi.waitFor(async () => { await flush(); expect(appRow("googledrive").textContent).toContain("Not allowed on Google"); });
    home.sent = [];
    await press("Try again", appRow("googledrive"));
    expect(home.sent[0]).toEqual({ path: "POST /api/connectors/apps/googledrive/sign-in", body: {} });
    await press("Cancel");
    await press("Back");
    expect(appRow("googlecalendar").textContent).toContain("Not allowed on Google");
    expect(appRow("googledrive").textContent).toContain("Not allowed on Google");
  });

  it("names the app that was not allowed beside the one it added, and takes another account after that", async () => {
    const signInCompany = { name: "Zoho", ticked: true as const };
    home.moreApps = [
      { ...APPS.find(({ id }) => id === "zendesk")!, id: "zohocrm", label: "Zoho CRM", signInCompany },
      { ...APPS.find(({ id }) => id === "zendesk")!, id: "zohobooks", label: "Zoho Books", signInCompany },
    ];
    await open({ kind: "detail", id: "zohocrm" });
    await type(labelled("Subdomain"), "eu");
    await press("Connect");
    const choice = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((one) => one.querySelector('[role="checkbox"]'))!;
    await press("Connect 2 apps", choice);
    home.answer = { status: "connected", accounts: [home.connect("zohocrm")], notAllowed: ["zohobooks"] };
    await comeBack();
    expect(document.querySelector("[data-toast]")?.textContent).toContain("Added Zoho CRM. Zoho did not allow Zoho Books.");
    await act(async () => { dialog().querySelector<HTMLButtonElement>("[data-add-account]")!.click(); });
    await type(dialog().querySelector<HTMLInputElement>("[data-accounts] input")!, "Side job");
    await press("Continue");
    expect(labelled("Subdomain").value).toBe("");
  });

  it("back from Templates' arrow takes the dim over in place and slides its page in from the left; an open from anywhere else does neither", async () => {
    const scrim = () => document.querySelector<HTMLElement>(".ca-scrim:not([data-exit-ghost])")!;
    expect(scrim().hasAttribute("data-handoff")).toBe(false);
    expect(dialog().hasAttribute("data-wipe-in")).toBe(false);
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    markConnectAppsReturn();
    await act(async () => { root.render(createElement(ConnectAppsWindow, { page: { kind: "home" }, nonce: 2, onClose, onTemplates: vi.fn() })); });
    expect(scrim().hasAttribute("data-handoff")).toBe(true);
    expect(dialog().getAttribute("data-wipe-in")).toBe("pop");
    const inside = scrim().querySelector(".ca-layout > :not(.ca-close) *")!;
    const page = inside.closest(".ca-layout > *")!;
    const end = (target: Element) => act(async () => { target.dispatchEvent(new AnimationEvent("animationend", { bubbles: true, animationName: "window-page-pop-in" })); });
    await end(inside);
    expect(scrim().querySelector(".ca-dialog")!.getAttribute("data-wipe-in"), "an animation inside a page is not the slide").toBe("pop");
    await end(page);
    expect(scrim().querySelector(".ca-dialog")!.hasAttribute("data-wipe-in")).toBe(false);
    expect(scrim().hasAttribute("data-handoff")).toBe(true);
  });

  it("opens on your apps with their accounts, then the popular ones to connect", () => {
    expect(dialog().getAttribute("aria-label")).toBe("Connect apps");
    expect(sideItem("Your apps").textContent).toBe("Your apps1");
    expect(titles()).toEqual(["Connected", "Popular"]);
    expect(listedApps()[0]).toBe("slack");
    expect(appRow("slack").textContent).toContain("ada@acme.test");
    expect(appRow("slack").textContent).toContain("1 account");
    expect(button("Connect Slack")).toBeUndefined();
    expect(button("Connect Outlook", appRow("outlook"))).toBeDefined();
  });

  it("lists every app once under All apps, saying what each does", async () => {
    await goTo("All apps");
    const ids = listedApps();
    expect(new Set(ids).size).toBe(ids.length);
    expect(sideItem("All apps").textContent).toBe(`All apps${ids.length}`);
    expect(ids.filter((id) => id?.startsWith("stripe")), "a vendor's own server and the list share a row").toEqual(["stripe"]);
    expect(ids.filter((id) => id === "linear"), "our own card and the list share a row").toHaveLength(1);
    expect(appRow("attio").textContent).toContain("A CRM built for you");
  });

  it("offers no Connect for an app that needs no sign-in", async () => {
    await goTo("All apps");
    expect(appRow("hackernews").textContent).toContain("Included");
    expect(button("Connect Hacker News", appRow("hackernews"))).toBeUndefined();
    await open({ kind: "detail", id: "hackernews" });
    expect(dialog().textContent).toContain("Hacker News needs no sign-in. Your bots can use it right away.");
  });

  it("asks for a pasted token only for an app the list does not have", async () => {
    await open({ kind: "detail", id: "linear" });
    expect(button("Connect Linear")).toBeDefined();
    expect(dialog().querySelector("[data-token-app]")).toBeNull();
    expect(button("Other ways to connect"), "a pasted token is not another way").toBeUndefined();
    await open({ kind: "detail", id: "trello" });
    expect(dialog().querySelector("[data-token-app='trello'] [data-guide-step='paste'] input")).not.toBeNull();
  });

  const withTokenApps = (status: { accounts: unknown[]; native: Record<string, boolean> }) =>
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => path === "/api/app-tokens" ? status : serve(path, init));

  it("connects a pasted key where the bots' actions look for it, not to the older token card", async () => {
    await open({ kind: "detail", id: "jira" });
    expect(dialog().querySelector("[data-token-app]")).toBeNull();
    expect(button("Other ways to connect"), "the key is the one way").toBeUndefined();
    await type(labelled("API token"), "right");
    await press("Connect");
    expect(home.sent.map((one) => one.path)).toEqual(["POST /api/connectors/apps/jira/key"]);
  });

  it("keeps a token connected before, takes one more beside it, and offers the list's way too", async () => {
    const board = (id: string, label: string) => ({ id: id.repeat(16), app: "jira", label, server: `jira-${id}`, via: "token", connectedAt: "2026-11-13T00:00:00Z" });
    const status = { accounts: [board("a", "Old board")], native: {} };
    const added: unknown[] = [];
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === "/api/app-tokens/jira") { added.push(JSON.parse(String(init?.body))); status.accounts = [...status.accounts, board("b", "New board")]; }
      return path.startsWith("/api/app-tokens") ? status : serve(path, init);
    });
    await open({ kind: "detail", id: "jira" });
    await act(async () => { dialog().querySelector<HTMLButtonElement>("[data-token-app='jira'] [data-add-account]")!.click(); });
    const form = dialog().querySelector<HTMLFormElement>("[data-token-app='jira'] form")!;
    for (const field of form.querySelectorAll("input")) await type(field, "acme");
    await press("Connect", form);
    expect(added).toEqual([{ fields: { site: "acme", email: "acme", token: "acme" } }]);
    expect([button("Disconnect Old board"), button("Disconnect New board")]).not.toContain(undefined);
    await press("Other ways to connect");
    await act(async () => { dialog().querySelector<HTMLButtonElement>("[data-way='key'] button")!.click(); });
    expect(labelled("API token")).not.toBeNull();
  });

  it("offers an app's own one-click sign-in after the list's way, once this build has it", async () => {
    withTokenApps({ accounts: [], native: { linear: true } });
    await open({ kind: "detail", id: "linear" });
    expect(button("Connect Linear")).toBeDefined();
    await press("Other ways to connect");
    expect([...dialog().querySelectorAll("[data-way]")].map((way) => way.getAttribute("data-way"))).toEqual(["own"]);
  });

  it("leads with the maker's own server, but with the list's way for a person who comes from a bot's card", async () => {
    await open({ kind: "detail", id: "stripe" });
    expect(dialog().querySelector("[data-app-page='stripe']")?.textContent).toContain("Stripe's own server");
    await open({ kind: "detail", id: "stripe", forBot: true });
    await press("Connect Stripe");
    expect(home.sent.map((one) => one.path)).toEqual(["POST /api/connectors/apps/stripe/sign-in"]);
  });

  it("shows one category from the side, the connected apps first", async () => {
    await goTo("Design");
    expect(listedApps()).toEqual(["figma"]);
    expect(sideItem("Design").getAttribute("aria-current")).toBe("page");
    await goTo("Communication");
    expect(titles()[0]).toBe("Connected");
    expect(listedApps()[0]).toBe("slack");
    await goTo("Your apps");
    expect(titles()).toEqual(["Connected", "Popular"]);
  });

  it("says when 1Password's state can't be read, and reads it again from Try again", async () => {
    fixture.loginsDown = true;
    act(() => root.unmount());
    forgetAnswers();
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await open({ kind: "detail", id: "1password" });
    expect(dialog().querySelector("[data-onepassword] [role=alert]")?.textContent).toBe("Couldn't load this.");
    fixture.loginsDown = false;
    await act(async () => { button("Try again")!.click(); });
    await vi.waitFor(() => expect(dialog().querySelector("[data-onepassword] input[type=password]")).not.toBeNull());
  });

  it("offers nothing on the phone that only the computer can do: a Connect in a row, 1Password's vault choices and its token", async () => {
    const manage = "Choose which bots use each vault in settings";
    const onePassword = async (status: OnePasswordStatus) => {
      fixture.onePassword = status;
      act(() => root.unmount());
      forgetAnswers();
      root = createRoot(document.body.appendChild(document.createElement("div")));
      await open({ kind: "detail", id: "1password" });
    };
    const vaults: OnePasswordStatus = { connected: true, vaults: [{ id: "v1", title: "Shared", items: 3, bots: "all" }], items: 3 };

    await onePassword(vaults);
    expect(button(manage), "the computer keeps it").toBeDefined();
    document.documentElement.dataset.mobileApp = "ios";
    await onePassword(vaults);
    expect(button(manage)).toBeUndefined();
    expect(button("Disconnect 1Password")).toBeDefined();
    await onePassword({ connected: false });
    expect(dialog().textContent).toContain("Connect 1Password on your computer. Then your bots can use it here too.");
    expect(dialog().querySelector('input[type="password"]')).toBeNull();

    await open({ kind: "home" });
    expect(button("Connect Outlook")).toBeUndefined();
    expect(button("Open Outlook")).toBeDefined();
  });

  it("filters the apps in place as you type, and opens the first one on Enter", async () => {
    await type(searchField(), "linear");
    expect(listedApps()).toEqual(["linear"]);
    await key(searchField(), "Enter");
    expect(dialog().querySelector("[data-app-page]")?.getAttribute("data-app-page")).toBe("linear");
    await press("Back");
    expect(dialog().querySelector("[data-app-page]")).toBeNull();
    expect(searchField().value, "the search is still there to go on from").toBe("linear");
  });

  it("walks from the search into its rows and back with the arrow keys", async () => {
    await type(searchField(), "lin");
    searchField().focus();
    await key(searchField(), "ArrowDown");
    expect(document.activeElement).toBe(button("Open Linear"));
    await key(document.activeElement!, "ArrowUp");
    expect(document.activeElement).toBe(searchField());
    await key(searchField(), "ArrowUp");
    expect(document.activeElement, "the list ends here").toBe(searchField());
  });

  it("offers Tako's own Email and a server of your own when no app is called that", async () => {
    await type(searchField(), "zzyzx");
    expect(dialog().textContent).toContain("No app called “zzyzx”");
    expect(listedApps()).toEqual(["email", "custom-mcp"]);
    await press("Clear search");
    expect(searchField().value).toBe("");
    expect(titles()).toEqual(["Connected", "Popular"]);
  });

  it("says Sign in again, not Connect, for a token app whose sign-in was refused, and opens its page ready to sign in in its place", async () => {
    const stale = { id: "a1a1a1a1a1a1a1a1", app: "trello", label: "Acme board", server: "trello", via: "token", connectedAt: "2026-11-13T00:00:00Z", needsReconnect: true };
    withTokenApps({ accounts: [stale], native: {} });
    await open({ kind: "home" });
    expect(appRow("trello").textContent).toContain("Sign-in ran out");
    await press("Sign in again to Trello");
    const page = dialog().querySelector("[data-token-app='trello']")!;
    expect(page.textContent).toContain("Sign-in ran out, so bots can't use it.");
    expect(page.querySelector("[data-guide-step='paste'] input"), "a new token goes in its place").not.toBeNull();
  });

  it("folds a token app's token into its one other-ways line when it can also sign in", async () => {
    withTokenApps({ accounts: [], native: { trello: true } });
    await open({ kind: "detail", id: "trello" });
    const page = () => dialog().querySelector("[data-token-app='trello']")!;
    expect(page().querySelector("[data-guide-step='sign-in']"), "the sign-in leads").not.toBeNull();
    await press("Other ways to connect");
    await press("Connect, Your own token");
    expect(page().querySelector("[data-guide-step='paste'] input"), "the token steps take over").not.toBeNull();
    expect(button("Connect, Sign in with Trello"), "and the sign-in waits in its place").toBeDefined();
  });

  it("waits for the MCP server list before it draws home, so what is connected is all there from the first frame", async () => {
    fixture.mcpServers = null;
    await open({ kind: "home" });
    expect(listedApps()).toEqual([]);
    fixture.mcpServers = [{ name: "notes", enabled: true }];
    publishLiveFrame({ kind: "mcp.changed" });
    await act(async () => { await vi.waitFor(() => expect(listedApps()[0]).toBe("slack")); });
    expect(dialog().querySelector("[data-own-servers]")?.textContent).toBe("Your own MCP servers1");
  });

  it("opens the servers page from your own servers, from the row that adds one, and from one a search finds", async () => {
    const serversPage = () => dialog().querySelector("[data-own-servers-page]");
    fixture.mcpServers = [{ name: "notes", enabled: true }, { name: "broken", enabled: false }];
    await open({ kind: "home" });
    await act(async () => { dialog().querySelector<HTMLButtonElement>("[data-own-servers]")!.click(); });
    expect(serversPage()).not.toBeNull();
    await press("Back");
    await type(searchField(), "own mcp");
    await press("Add, Your own MCP server");
    expect(serversPage()).not.toBeNull();
    await press("Back");
    await type(searchField(), "broken");
    expect(appRow("mcp:broken").textContent, "a server that failed its test is still found, as off").toContain("Off");
    await press("Open broken");
    expect(serversPage()).not.toBeNull();
  });

  it("lists a saved server at a vendor's own address as off among your apps, as a moved bot's Stripe is", async () => {
    fixture.mcpServers = [{ name: "stripe", type: "http", url: "https://mcp.stripe.com", headerKeys: [], enabled: false }];
    await open({ kind: "home" });
    expect(appRow("stripe").textContent).toContain("Off");
    expect(sideItem("Your apps").textContent).toBe("Your apps2");
  });

  it("waits in the row of the account being signed in to again, also when that began in the list", async () => {
    const server = (name: string) => ({ name, type: "http", url: "https://mcp.stripe.com", headerKeys: [], enabled: true, auth: "needs-sign-in" });
    fixture.mcpServers = [server("stripe"), server("stripe-2")];
    fixture.api.mockImplementation((path: string, init?: RequestInit) => path === "/api/mcp/servers/stripe/sign-in" ? new Promise(() => {}) : serve(path, init));
    await open({ kind: "home" });
    await press("Sign in again to Stripe");
    await press("Open Stripe");
    const row = (name: string) => dialog().querySelector(`[data-remote-account='${name}']`)?.textContent;
    expect(row("stripe")).toContain("Waiting for Stripe");
    expect(row("stripe-2")).toContain("Sign-in ran out");
    expect(dialog().querySelector("[data-accounts]")?.textContent.match(/Waiting for Stripe/g)).toHaveLength(1);
  });

  it("closes on Escape, and the search's Escape only clears it", async () => {
    searchField().focus();
    await type(searchField(), "sla");
    await key(searchField(), "Escape");
    expect(searchField().value).toBe("");
    expect(onClose).not.toHaveBeenCalled();
    await type(searchField(), "lin");
    button("Open Linear")!.focus();
    await key(document.activeElement!, "Escape");
    expect(searchField().value, "from a row too").toBe("");
    expect(document.activeElement).toBe(searchField());
    expect(onClose).not.toHaveBeenCalled();
    await key(searchField(), "Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape when focus has dropped out of the window, as on Gmail's page after Connect", async () => {
    await open({ kind: "detail", id: "gmail" });
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    await act(async () => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("signing in to an app", () => {
  it("opens the app's page from its row, takes the code that window sends back, and shows the app connected", async () => {
    await press("Connect Asana", appRow("asana"));
    expect(home.sent).toEqual([{ path: "POST /api/connectors/apps/asana/sign-in", body: {} }]);
    expect(popup.at).toEqual(["https://login.example/asana"]);
    expect(dialog().textContent).toContain("Waiting for Asana");
    expect(dialog().textContent, "asked for only when nothing comes back").not.toContain("Address of the last page");
    await comeBackWith("c0de");
    await flush();
    expect(home.sent.at(-1)).toEqual({ path: "POST /api/connectors/sign-ins/h1", body: { code: "c0de" } });
    expect(dialog().querySelector("[data-app-page='asana'] [data-account='acc_asana']")?.textContent).toContain("Work");
    expect(document.querySelector("[data-toast]")?.textContent).toContain("Added Asana");
    expect(popup.closed).toBe(true);
  });

  it("takes a code from no other page and no other window", async () => {
    await press("Connect Asana", appRow("asana"));
    await comeBackWith("c0de", { origin: "https://evil.example" });
    await comeBackWith("c0de", { source: {} });
    await flush();
    expect(home.sent.filter(({ path }) => path.includes("/sign-ins/"))).toEqual([]);
  });

  it("asks for the address once the window closed with nothing back, and says why an address is no good", async () => {
    vi.useFakeTimers();
    try {
      await press("Connect Asana", appRow("asana"));
      popup.closed = true;
      await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
      const field = labelled("Address of the last page");
      await press("Finish sign-in");
      expect(alerts()).toEqual(["Paste the address first."]);
      await type(field, "https://secrets.activepieces.com/redirect");
      await press("Finish sign-in");
      expect(alerts()).toEqual(["That address has no sign-in in it."]);
      expect(field.value, "what was typed stays").toBe("https://secrets.activepieces.com/redirect");
      await type(field, " https://secrets.activepieces.com/redirect?code=c0de ");
      await press("Finish sign-in");
      expect(home.sent.at(-1)?.body).toEqual({ address: "https://secrets.activepieces.com/redirect?code=c0de" });
      expect(dialog().querySelector("[data-account='acc_asana']")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a sign-in that was finished elsewhere, says why one failed, and offers another try", async () => {
    vi.useFakeTimers();
    try {
      await press("Connect Asana", appRow("asana"));
      home.answer = { status: "failed", message: "Asana said no." };
      await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
      expect(alerts()).toEqual(["Asana said no."]);
      home.answer = { status: "waiting" };
      await press("Try again");
      home.answer = { status: "connected", accounts: [home.connect("asana")], notAllowed: [] };
      await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
      expect(dialog().querySelector("[data-account='acc_asana']")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up after fifteen minutes and says so", async () => {
    vi.useFakeTimers();
    try {
      await press("Connect Asana", appRow("asana"));
      await act(async () => { await vi.advanceTimersByTimeAsync(15 * 60_000 + 5_000); });
      expect(alerts()).toEqual(["The sign-in ran out of time. Try again."]);
      expect(button("Try again")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says when the browser blocked the page, and opens it again", async () => {
    vi.stubGlobal("open", () => null);
    await press("Connect Asana", appRow("asana"));
    expect(alerts()).toEqual(["The sign-in page was blocked. Open it again."]);
    vi.stubGlobal("open", () => popup);
    await press("Open again");
    expect(alerts()).toEqual([]);
  });

  it("Cancel ends the wait", async () => {
    await press("Connect Asana", appRow("asana"));
    await press("Cancel");
    expect(button("Connect Asana")).toBeDefined();
    await comeBackWith("c0de");
    expect(home.sent).toHaveLength(1);
  });

  describe("to an app that asks for fields first", () => {
    const connectAs = async (subdomain: string) => { await type(labelled("Subdomain"), subdomain); await press("Connect"); };

    it("keeps what was typed for another try, also after leaving the page", async () => {
      await open({ kind: "detail", id: "zendesk" });
      await connectAs("acme");
      home.answer = { status: "failed", message: "Zendesk said no." };
      await comeBack();
      await draw({ kind: "home" });
      await draw({ kind: "detail", id: "zendesk" });
      expect(alerts()).toEqual(["Zendesk said no."]);
      home.answer = { status: "waiting" };
      home.sent = [];
      await press("Connect");
      expect(home.sent).toEqual([{ path: "POST /api/connectors/apps/zendesk/sign-in", body: { values: { subdomain: "acme" } } }]);
    });

    it("closes the form once connected, and opens an empty one for the next account", async () => {
      await open({ kind: "detail", id: "zendesk" });
      await connectAs("acme");
      home.answer = { status: "connected", accounts: [home.connect("zendesk")], notAllowed: [] };
      await comeBack();
      expect(dialog().querySelector("[data-account='acc_zendesk']")).not.toBeNull();
      home.answer = { status: "waiting" };
      await act(async () => { dialog().querySelector<HTMLButtonElement>("[data-add-account]")!.click(); });
      await type(dialog().querySelector<HTMLInputElement>("[data-accounts] input")!, "Side job");
      await press("Continue");
      expect(labelled("Subdomain").value).toBe("");
      await connectAs("side");
      expect(home.sent.at(-1)?.body).toEqual({ label: "Side job", values: { subdomain: "side" } });
      home.answer = { status: "connected", accounts: [home.connect("zendesk", { id: "acc_side", label: "Side job" })], notAllowed: [] };
      await comeBack();
      expect([...dialog().querySelectorAll<HTMLElement>("[data-account]")].map((row) => row.dataset.account)).toEqual(["acc_zendesk", "acc_side"]);
      expect(dialog().querySelector("form")).toBeNull();
    });
  });

  it("signs in again in the refused account's place", async () => {
    fixture.accounts = [{ ...SLACK, needsReconnect: true }];
    await open({ kind: "detail", id: "slack" });
    expect(dialog().querySelector("[data-account='acc_1']")?.textContent).toContain("Sign-in ran out, so bots can't use it.");
    await press("Sign in again to Slack as Acme");
    expect(home.sent.at(-1)).toEqual({ path: "POST /api/connectors/apps/slack/sign-in", body: { replaces: "acc_1" } });
  });
});

describe("connecting with a key", () => {
  it("asks for the app's own fields, checks them, keeps what was typed when the app says no, and connects", async () => {
    await open({ kind: "detail", id: "attio" });
    expect(dialog().querySelector<HTMLAnchorElement>("a[href='https://app.attio.com/keys']")?.textContent).toBe("your keys");
    await press("Connect");
    expect(home.sent).toEqual([]);
    expect(dialog().textContent).toContain("Fill in Workspace.");
    expect(document.activeElement, "the first field to fix").toBe(labelled("Workspace"));
    await type(labelled("Workspace"), " acme ");
    await type(labelled("Access token"), "wrong");
    await type(labelled("Page size (optional)"), "ten");
    await press("Connect");
    expect(dialog().textContent).toContain("Page size must be a number.");
    await type(labelled("Page size (optional)"), "10");
    await press("Connect");
    expect(alerts()).toEqual(["Attio didn't accept that key."]);
    expect(labelled("Workspace").value).toBe(" acme ");
    await type(labelled("Access token"), "right");
    await press("Connect");
    expect(home.sent.at(-1)).toEqual({ path: "POST /api/connectors/apps/attio/key", body: { values: { workspace: "acme", token: "right", limit: 10 } } });
    expect(dialog().querySelector("[data-account='acc_attio']")).not.toBeNull();
  });

  it("keeps the form and what was typed when the answer names no account", async () => {
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => path.endsWith("/attio/key") ? {} : serve(path, init));
    await open({ kind: "detail", id: "attio" });
    await type(labelled("Workspace"), "acme");
    await type(labelled("Access token"), "right");
    await press("Connect");
    expect(alerts()).toHaveLength(1);
    expect(labelled("Workspace").value).toBe("acme");
  });
});

describe("IMAP, which Tako's own Email took the place of", () => {
  const connectedImap = (patch: Partial<ConnectedAccount> = {}) => { fixture.accounts = [SLACK, account("acc_imap", "imap", { label: "Shop mail", way: "key", ...patch })]; };

  it("is in no list and no search for a person who never connected it; a link to it opens Email", async () => {
    await goTo("All apps");
    expect(listedApps()).not.toContain("imap");
    await type(searchField(), "imap");
    expect(listedApps()[0]).toBe("email");
    expect(listedApps()).not.toContain("imap");
    await open({ kind: "detail", id: "imap" });
    expect(headings()).toContain("Email");
  });

  it("stays among your apps once connected, and its page leads to Email and out, not to more of it", async () => {
    connectedImap();
    await open({ kind: "home" });
    expect(appRow("imap").textContent).toContain("Shop mail");
    await press("Open IMAP");
    expect(dialog().textContent).toContain("This connection keeps working until you disconnect it.");
    expect(dialog().textContent).not.toContain("Add another account");
    await press("Disconnect Shop mail from IMAP");
    await press("Disconnect Shop mail from IMAP");
    expect(home.sent).toEqual([{ path: "DELETE /api/connectors/accounts/acc_imap", body: {} }]);
    expect(headings(), "gone from the list, so its place is Email's").toContain("Email");
  });

  it("sends a person whose IMAP password ran out to Email, not to another try", async () => {
    connectedImap({ needsReconnect: true });
    await open({ kind: "detail", id: "imap" });
    expect(button("Sign in again to IMAP as Shop mail")).toBeUndefined();
    expect(dialog().textContent).toContain("It reads, sends, moves and marks mail.");
    expect(dialog().textContent).not.toContain("keeps working");
    await press("Open Email");
    expect(headings()).toContain("Email");
    await open({ kind: "home" });
    expect(appRow("imap").textContent).not.toContain("Sign in again");
    await press("Open Email, IMAP");
    expect(headings()).toContain("Email");
  });
});

describe("an app's accounts", () => {
  it("says what disconnecting does before it does it, then the account is gone", async () => {
    await open({ kind: "detail", id: "slack" });
    const acme = () => dialog().querySelector("[data-account='acc_1']");
    expect(acme()?.textContent).toContain("ada@acme.test");
    await press("Disconnect Acme from Slack");
    expect(home.sent).toEqual([]);
    expect(acme()?.textContent).toContain("Bots can't use it until you connect one again.");
    await press("Cancel");
    expect(acme()?.textContent).toContain("ada@acme.test");
    await press("Disconnect Acme from Slack");
    await press("Disconnect Acme from Slack");
    expect(home.sent).toEqual([{ path: "DELETE /api/connectors/accounts/acc_1", body: {} }]);
    expect(acme()).toBeNull();
    expect(button("Connect Slack")).toBeDefined();
    expect(dialog().textContent, "what is left to do there, once it is gone here").toContain("Also remove Activepieces at Slack.");
  });

  it("no longer says what is left to do at the app once it is connected again", async () => {
    await open({ kind: "detail", id: "slack" });
    await press("Disconnect Acme from Slack");
    await press("Disconnect Acme from Slack");
    await press("Connect Slack");
    home.answer = { status: "connected", accounts: [home.connect("slack")], notAllowed: [] };
    await comeBack();
    expect(dialog().querySelector("[data-account='acc_slack']")).not.toBeNull();
    expect(dialog().textContent).not.toContain("Also remove Activepieces at Slack.");
  });

  it("asks in the phone app's own sheet before it disconnects there", async () => {
    document.documentElement.dataset.mobileApp = "ios";
    await open({ kind: "detail", id: "slack" });
    const sheet = () => dialog().querySelector<HTMLElement>('[role="dialog"]')!;
    await press("Disconnect Acme from Slack");
    expect(sheet().textContent).toContain("Bots can't use it until you connect one again. Also remove Activepieces at Slack.");
    expect(home.sent).toEqual([]);
    await press("Disconnect", sheet());
    expect(home.sent).toEqual([{ path: "DELETE /api/connectors/accounts/acc_1", body: {} }]);
    expect(dialog().querySelector("[data-account='acc_1']")).toBeNull();
  });

  describe("two of one app", () => {
    const uses = (bot: string) => picker(`Account ${bot} uses for Slack`).textContent;
    const newBots = "Account new bots use for Slack";
    beforeEach(async () => {
      fixture.bots = [["scout", "Scout"], ["pepper", "Pepper"], ["basil", "Basil"]].map(([id, name]) => ({ id, name, modelSelection: { instanceId: "claude" } }));
      fixture.accounts = [SLACK, account("acc_2", "slack", { label: "Home", connectedAt: 2 })];
      await open({ kind: "detail", id: "slack" });
    });

    it("lets each bot pick one, and sends the pick for the ones made later as that and nothing more", async () => {
      expect(["Scout", "Pepper", "Basil"].map(uses), "the first one connected").toEqual(["Acme", "Acme", "Acme"]);
      await choose("Account Pepper uses for Slack", "Home");
      expect(["Scout", "Pepper", "Basil"].map(uses)).toEqual(["Acme", "Home", "Acme"]);
      home.sent = [];
      await choose(newBots, "Home");
      expect(picker(newBots).textContent).toBe("Home");
      expect(home.sent).toEqual([{ path: "PUT /api/connectors/slack/account-choice", body: { accountId: "acc_2" } }]);
    });

    it("moves a bot off an account that goes, and says so first", async () => {
      await choose("Account Pepper uses for Slack", "Home");
      await press("Disconnect Home from Slack");
      expect(dialog().querySelector("[data-account='acc_2']")?.textContent).toContain("Pepper goes back to Acme.");
      home.sent = [];
      await press("Disconnect Home from Slack");
      expect(home.sent).toEqual([{ path: "DELETE /api/connectors/accounts/acc_2", body: {} }]);
      expect(dialog().textContent, "it was told where it goes").not.toContain("Its account is gone");
    });

    it("gives new bots the next account when the one they use goes", async () => {
      await press("Disconnect Acme from Slack");
      expect(dialog().querySelector("[data-account='acc_1']")?.textContent).toContain("Bots on it use Home from now on.");
      await press("Disconnect Acme from Slack");
      expect(home.sent).toEqual([{ path: "DELETE /api/connectors/accounts/acc_1", body: {} }, { path: "PUT /api/connectors/slack/account-choice", body: { accountId: "acc_2" } }]);
    });

    it("asks to pick again for a bot whose account is gone", async () => {
      home.choices = { defaults: {}, bots: { pepper: { slack: "acc_gone" } } };
      await open({ kind: "detail", id: "slack" });
      expect(uses("Pepper")).toBe("Pick an account");
      expect(dialog().querySelector("[data-account-bot='pepper']")?.textContent).toContain("Its account is gone");
    });

    it("adds one more by name", async () => {
      await act(async () => { dialog().querySelector<HTMLButtonElement>("[data-add-account]")!.click(); });
      await type(dialog().querySelector<HTMLInputElement>("[data-accounts] input")!, "Side job");
      await press("Continue");
      expect(home.sent.at(-1)).toEqual({ path: "POST /api/connectors/apps/slack/sign-in", body: { label: "Side job" } });
    });
  });
});

describe("opened again", () => {
  const openAgain = async (page: Parameters<typeof ConnectAppsWindow>[0]["page"]) => {
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    fixture.api.mockClear();
    await act(async () => { root.render(createElement(ConnectAppsWindow, { page, nonce: ++nonce, onClose, onTemplates: vi.fn() })); });
  };

  it.each([
    ["the list of apps", { kind: "home" }, () => appRow("slack").textContent],
    ["one app's page", { kind: "detail", id: "slack" }, () => dialog().querySelector("[data-account='acc_1']")?.textContent],
  ] as const)("shows %s at once and asks nothing", async (_, page, shown) => {
    await open(page);
    await openAgain(page);
    expect(shown()).toContain("ada@acme.test");
    await flush();
    expect(fixture.api.mock.calls.map(([path]) => path)).toEqual([]);
  });

  it("asks for the accounts once when one was connected while it was closed, with the last ones up until then", async () => {
    act(() => root.unmount());
    home.connect("asana");
    connectedAppsChanged();
    await openAgain({ kind: "home" });
    expect(appRow("slack").textContent).toContain("ada@acme.test");
    await vi.waitFor(async () => { await flush(); expect(appRow("asana").textContent).toContain("1 account"); });
    expect(fixture.api.mock.calls.filter(([path]) => path === "/api/connectors/accounts")).toHaveLength(1);
  });

  it("keeps the apps on screen when they can't be read again, and says so", async () => {
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => { if (path === "/api/connectors/accounts") throw new Error("no answer"); return serve(path, init); });
    connectedAppsChanged();
    await flush();
    expect(appRow("slack").textContent).toContain("ada@acme.test");
    expect(alerts()).toHaveLength(1);
  });
});

describe("what an app can do", () => {
  it("has its line in place before the actions are in, with their count", async () => {
    fixture.api.mockImplementation((path: string, init?: RequestInit) => path.endsWith("/actions") ? new Promise(() => {}) : serve(path, init));
    await open({ kind: "detail", id: "slack" });
    expect(dialog().querySelector("[data-app-abilities] button")?.textContent).toBe("What bots can do with Slack2");
  });

  it("keeps reads, changes and deletes apart", async () => {
    await open({ kind: "detail", id: "slack" });
    expect(dialog().querySelectorAll("[data-ability]"), "folded until asked for").toHaveLength(0);
    await unfold("What bots can do with Slack");
    const groups = [...dialog().querySelectorAll("[data-app-abilities] [role=group]")].map((group) => [group.getAttribute("aria-label"), [...group.querySelectorAll("[data-ability]")].map((row) => row.textContent)]);
    expect(groups).toEqual([["Read", ["Find a person"]], ["Create and change", ["Send a message"]], ["Delete", ["Delete a message"]]]);
  });

  it("opens a long list on its first twelve, and a search looks through all of them", async () => {
    await open({ kind: "detail", id: "attio" });
    await unfold("What bots can do with Attio");
    const abilities = () => [...dialog().querySelectorAll("[data-ability]")].map((row) => row.textContent);
    expect(abilities()).toHaveLength(12);
    const search = dialog().querySelector<HTMLInputElement>("[data-app-abilities] input[type=search]")!;
    await type(search, "thing 16");
    expect(abilities()).toEqual(["Find thing 16"]);
    await type(search, "");
    await press("Show 4 more");
    expect(abilities()).toHaveLength(16);
  });
});

describe("connected apps whose answer takes long", () => {
  const LONG_MS = 10_000;
  const NOTHING_YET = "Nothing connected yet";
  const hold = (held: string) => {
    let release = () => {};
    const released = new Promise<void>((done) => { release = done; });
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === held) await released;
      return serve(path, init);
    });
    return release;
  };
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    ["/api/connectors/accounts", LONG_MS], ["/api/connectors/apps", LONG_MS], ["/api/connectors/directory", LONG_MS],
    ["/api/mcp/servers", 4_000], ["/api/logins", 4_000], ["/api/app-tokens", 4_000], ["/api/email", 4_000],
  ])("says nothing about what is connected while %s is on its way for %i ms, and then lists it", async (held, ms) => {
    const release = hold(held);
    await open({ kind: "home" });
    expect(searchField().placeholder).toBe("Search apps");
    await wait(ms);
    expect(dialog().textContent).not.toContain(NOTHING_YET);
    expect(sideItem("Your apps").textContent).toBe("Your apps");
    expect(sideItem("All apps").textContent).toBe("All apps");
    expect(listedApps()).toEqual([]);
    release();
    await flush();
    expect(sideItem("Your apps").textContent).toBe("Your apps1");
    expect(listedApps()[0]).toBe("slack");
    expect(searchField().placeholder).toMatch(/^Search \d+ apps$/);
  });

  const SIDE_CHECKS = [["/api/email", "Email"], ["/api/logins", "1Password"], ["/api/app-tokens", "apps with your own token"], ["/api/mcp/servers", "MCP servers"]] as const;
  const refuse = (...failing: string[]) => fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (failing.includes(path)) throw new ApiError("no", 500, {});
    return serve(path, init);
  });

  it.each(SIDE_CHECKS)("names what could not be checked when %s fails and nothing else is connected, until Try again answers", async (failing, name) => {
    fixture.accounts = [];
    refuse(failing);
    await open({ kind: "home" });
    expect(dialog().textContent).toContain(`Couldn't check ${name}`);
    expect(dialog().textContent).not.toContain(NOTHING_YET);
    expect(sideItem("Your apps").textContent).toBe("Your apps");
    const release = hold(failing);
    await press("Try again");
    expect(button("Try again")!.getAttribute("aria-busy")).toBe("true");
    expect(dialog().textContent).toContain(`Couldn't check ${name}`);
    release();
    await flush();
    expect(dialog().textContent).toContain(NOTHING_YET);
    expect(dialog().textContent).not.toContain("Couldn't check");
    expect(sideItem("Your apps").textContent).toBe("Your apps0");
  });

  it.each(SIDE_CHECKS)("shows the window without %s when that takes too long, and says so beside what is connected", async (held, name) => {
    const release = hold(held);
    await open({ kind: "home" });
    await wait(LONG_MS);
    expect(listedApps()[0]).toBe("slack");
    expect(dialog().textContent).toContain(`Couldn't check ${name}`);
    expect(sideItem("Your apps").textContent).toBe("Your apps");
    const order = listedApps();
    release();
    await flush();
    expect(dialog().textContent).not.toContain("Couldn't check");
    expect(listedApps()).toEqual(order);
    expect(sideItem("Your apps").textContent).toBe("Your apps1");
  });

  it("names everything that could not be checked, and what Try again then finds connected", async () => {
    fixture.accounts = [];
    refuse("/api/email", "/api/logins");
    await open({ kind: "home" });
    expect(dialog().textContent).toContain("Couldn't check Email and 1Password");
    fixture.onePassword = { connected: true };
    refuse();
    await press("Try again");
    expect(dialog().textContent).not.toContain(NOTHING_YET);
    expect(dialog().textContent).toContain("Connected1Password");
    expect(titles()).toEqual(["Popular"]);
    expect(sideItem("Your apps").textContent).toBe("Your apps1");
  });

  it("says beside the connected apps what a late answer found, and moves no row for it", async () => {
    const release = hold("/api/logins");
    fixture.onePassword = { connected: true };
    await open({ kind: "home" });
    await wait(LONG_MS);
    const order = listedApps();
    release();
    await flush();
    expect(listedApps()).toEqual(order);
    expect(dialog().textContent).toContain("Also connected: 1Password");
    expect(sideItem("Your apps").textContent).toBe("Your apps2");
  });

  it("names the MCP servers and counts no apps when the list of the makers' own servers fails", async () => {
    fixture.accounts = [];
    refuse("/api/connectors/directory");
    await open({ kind: "home" });
    expect(dialog().textContent).toContain("Couldn't check MCP servers");
    expect(searchField().placeholder).toBe("Search apps");
    refuse();
    await press("Try again");
    expect(dialog().textContent).toContain(NOTHING_YET);
    expect(searchField().placeholder).toMatch(/^Search \d+ apps$/);
  });

  it("offers no way to connect an app, on its page or in a search, before it is known whether it is connected", async () => {
    const release = hold("/api/connectors/accounts");
    await open({ kind: "detail", id: "slack" });
    await wait(LONG_MS);
    expect(dialog().querySelector("[data-app-page]")).toBeNull();
    await open({ kind: "home" });
    await type(searchField(), "slack");
    await wait(LONG_MS);
    expect(listedApps()).toEqual([]);
    release();
    await flush();
    expect(listedApps()[0]).toBe("slack");
    expect(button("Connect Slack")).toBeUndefined();
  });

  it.each(["/api/connectors/accounts", "/api/connectors/apps"])("does not say nothing is connected while Try again is on its way to %s", async (failing) => {
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === failing) throw new ApiError("no", 500, {});
      return serve(path, init);
    });
    await open({ kind: "home" });
    const release = hold(failing);
    await press("Try again");
    await wait(LONG_MS);
    expect(dialog().textContent).not.toContain(NOTHING_YET);
    expect(sideItem("Your apps").textContent).toBe("Your apps");
    release();
    await flush();
    expect(sideItem("Your apps").textContent).toBe("Your apps1");
  });
});

describe("connected apps that could not be read", () => {
  it("says Home is offline, never that nothing is connected, and reads them again on Try again", async () => {
    home.offline = true;
    await open({ kind: "home" });
    expect(dialog().textContent).toContain("Home is offline");
    expect(sideItem("Your apps").textContent).toBe("Your apps");
    expect(dialog().textContent).not.toContain("Nothing connected yet");
    home.offline = false;
    await press("Try again");
    expect(sideItem("Your apps").textContent).toBe("Your apps1");
    expect(dialog().textContent).not.toContain("Home is offline");
  });

  it("offers no way to connect on an app's own page while Home is offline, only Try again", async () => {
    home.offline = true;
    await open({ kind: "detail", id: "attio" });
    expect(dialog().textContent).toContain("Home is offline");
    expect(dialog().querySelector("form")).toBeNull();
    expect(button("Connect")).toBeUndefined();
    home.offline = false;
    await press("Try again");
    expect(labelled("Workspace")).toBeDefined();
  });

  it("says so too after a sign-in that failed, in place of its Try again", async () => {
    await press("Connect Asana", appRow("asana"));
    home.answer = { status: "failed", message: "Asana said no." };
    await comeBack();
    expect(alerts()).toEqual(["Asana said no."]);
    home.offline = true;
    connectedAppsChanged();
    await flush();
    expect(dialog().textContent).toContain("Home is offline");
    expect(dialog().textContent).not.toContain("Asana said no.");
  });

  it.each([["failed", () => { throw new ApiError("no", 500, {}); }], ["came back without a list", () => ({})]])("says it could not check when the read %s", async (_, answer) => {
    fixture.api.mockImplementation(async (path: string, init?: RequestInit) => path === "/api/connectors/accounts" ? answer() : serve(path, init));
    await open({ kind: "home" });
    expect(dialog().textContent).toContain("Couldn't check your apps");
    expect(dialog().textContent).not.toContain("Nothing connected yet");
  });
});
