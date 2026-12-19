// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock("@/components/Avatar", () => ({ MausAvatar: () => createElement("span", { "data-mascot": "" }) }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: { bots: [], config: {} }, dispatch: fixture.dispatch }),
}));
vi.mock("./CreateBotDialog", () => ({ openCreateBot: vi.fn() }));
import { RELEASES_PAGE } from "../../shared/release-notes";
import { OwnServerSetup, PlaceSetup } from "./PlaceSetup";
import { MacEmptyMain, useMacEmptyPrompt } from "./MacEmptyMain";

let host: HTMLDivElement, root: Root;
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const q = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const byText = (label: string) => [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === label);
const click = async (target: Element | null | undefined) => { expect(target).toBeTruthy(); await act(async () => { (target as HTMLElement).click(); }); await settle(); };
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
// a confirm answered in a test closes its own root once its exit ends; wiping the page before that leaves the root
// removing nodes that are gone, which throws in whichever test runs then
const confirmsClosed = async () => {
  for (let i = 0; i < 100 && document.querySelector("[role=alertdialog]"); i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
};
afterEach(async () => { await confirmsClosed(); await act(async () => root.unmount()); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("a server of one's own is installed from this app's release, kept running on the tailnet, paired, and connected by the link it prints", async () => {
  const workspaces = { add: vi.fn(async () => true) };
  vi.stubGlobal("duskDesktop", { workspaces, app: { version: "0.2.49-nightly.1", ownPage: true } });
  const onClose = vi.fn();
  await act(async () => { root.render(createElement(PlaceSetup, { onClose })); });
  expect([...document.querySelectorAll("[data-setup-command]")].map((line) => line.textContent)).toEqual([
    `npm install -g ${RELEASES_PAGE}/download/v0.2.49-nightly.1/duskbot-0.2.49-nightly.1.tgz`,
    "duskbot service install --tailscale",
    "duskbot pair --label desktop",
  ]);
  expect(document.body.textContent).not.toMatch(/dusk\.bot|relay/i);
  await type(q<HTMLInputElement>("[data-setup-address]")!, "http://10.0.0.5:8799");
  await act(async () => { q<HTMLFormElement>("form")!.requestSubmit(); });
  expect(q("[role=alert]")?.textContent).toBe("Use an https:// address. Plain http only works through an SSH tunnel, at http://127.0.0.1.");
  expect(workspaces.add).not.toHaveBeenCalled();
  await type(q<HTMLInputElement>("[data-setup-address]")!, "Pair link: https://box.tail1.ts.net/pair#code=ABCD-2345-EFGH this computer: http://127.0.0.1:8799/pair#code=ABCD-2345-EFGH");
  expect(q("[data-setup-code]")).toBeNull();
  await act(async () => { q<HTMLFormElement>("form")!.requestSubmit(); });
  await settle();
  expect(workspaces.add).toHaveBeenCalledWith("link", "https://box.tail1.ts.net/pair#code=ABCD-2345-EFGH");
  expect(onClose).toHaveBeenCalled();
});

it("a server main could not reach keeps the sheet open with main's reason, and an address and code connect too", async () => {
  const workspaces = { add: vi.fn(async () => { throw new Error("Error invoking remote method 'workspaces:add': Error: box.tail1.ts.net isn't answering"); }) };
  vi.stubGlobal("duskDesktop", { workspaces, app: { version: "1.0.0", ownPage: true } });
  const onClose = vi.fn();
  await act(async () => { root.render(createElement(PlaceSetup, { onClose })); });
  await type(q<HTMLInputElement>("[data-setup-address]")!, "box.tail1.ts.net");
  await type(q<HTMLInputElement>("[data-setup-code]")!, "abcd2345efgh");
  await act(async () => { q<HTMLFormElement>("form")!.requestSubmit(); });
  await settle();
  expect(workspaces.add).toHaveBeenCalledWith("link", "https://box.tail1.ts.net/pair#code=ABCD-2345-EFGH");
  expect(q("[role=alert]")?.textContent).toBe("box.tail1.ts.net isn't answering");
  expect(onClose).not.toHaveBeenCalled();
});

it("from the rail it offers a new organization and another account under the server choice, and no dusk cloud", async () => {
  const onAccount = vi.fn();
  vi.stubGlobal("duskDesktop", { cloudAccount: {}, workspaces: { add: vi.fn() } });
  await act(async () => { root.render(createElement(PlaceSetup, { onClose: vi.fn(), onAccount, choices: { cloud: true, link: true, address: true, organization: true, account: true } })); });
  expect(q("[data-place-add-choice=cloud]")).toBeNull();
  expect(q("[data-place-add-choice=server]")).toBeTruthy();
  await click(q("[data-place-add-choice=account]"));
  expect(onAccount).toHaveBeenCalled();
  await click(q("[data-place-add-choice=organization]"));
  expect(q("[data-place-setup=organization]")).toBeTruthy();
});

it("a server signed in to the account but not connected here goes straight to its address", async () => {
  vi.stubGlobal("duskDesktop", { workspaces: { add: vi.fn() } });
  await act(async () => { root.render(createElement(PlaceSetup, { onClose: vi.fn(), connect: "studio" })); });
  expect(q("h2")?.textContent).toBe("Connect studio");
  expect(q("[data-place-setup-way=address]")).toBeTruthy();
});

it("the app's sheet offers no dusk cloud to buy: it opens on adding a server", async () => {
  vi.stubGlobal("duskDesktop", { cloudAccount: {} });
  const { openPlaceSetup } = await import("@/lib/place-setup");
  const { PlaceSetupHost } = await import("./PlaceSetupHost");
  openPlaceSetup();
  await act(async () => { root.render(createElement(PlaceSetupHost)); });
  await settle();
  expect(q("[data-place-setup=server]")).toBeTruthy();
  expect(q("[data-place-add-choice=cloud]")).toBeNull();
  expect(fixture.dispatch).not.toHaveBeenCalled();
});

it("the rail's sheet offers no cloud to buy, and hands a server to the app window through main", async () => {
  const onBuy = vi.fn(), onServer = vi.fn(), onClose = vi.fn();
  vi.stubGlobal("duskDesktop", { cloudAccount: {}, workspaces: { add: vi.fn() } });
  await act(async () => { root.render(createElement(PlaceSetup, { onClose, onBuy, onServer, choices: { cloud: true, link: true, address: true, organization: true } })); });
  expect(q("[data-place-add-choice=cloud]")).toBeNull();
  await click(q("[data-place-add-choice=server]"));
  expect(onServer).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onBuy).not.toHaveBeenCalled();
});

it("this computer with no bots names the server they are on and switches there", async () => {
  const open = vi.fn(async () => true);
  vi.stubGlobal("duskDesktop", { platform: "darwin", elsewhere: { open } });
  const onClose = vi.fn();
  await act(async () => { root.render(createElement(MacEmptyMain, { from: { id: "vps-1", name: "my-vps", why: "moved" }, onClose })); });
  await settle();
  expect(q("[role=dialog] h2")?.textContent).toBe("Your bots are on my-vps");
  expect(byText("New bot")).toBeUndefined();
  expect(q("[data-mac-empty-open]")?.textContent).toBe("Switch to my-vps");
  await click(q("[data-mac-empty-open]"));
  expect(open).toHaveBeenCalledWith("vps-1");
  expect(onClose).not.toHaveBeenCalled();
});

it("a switch that fails says so in the dialog", async () => {
  vi.stubGlobal("duskDesktop", { elsewhere: { open: vi.fn(async () => false) } });
  await act(async () => { root.render(createElement(MacEmptyMain, { from: { id: "team", name: "Studio", why: "team" }, onClose: vi.fn() })); });
  await settle();
  await click(q("[data-mac-empty-open]"));
  expect(q("[role=alert]")?.textContent).toContain("Couldn't reach Studio");
});

function PromptHost({ id }: { id: string }) {
  const [shown, dismiss] = useMacEmptyPrompt({ id, name: id, why: "moved" });
  return shown ? createElement(MacEmptyMain, { from: { id, name: id, why: "moved" }, onClose: dismiss }) : null;
}

it("the no-bots dialog shows once per place and closes on not now, Escape or a click outside", async () => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
  vi.stubGlobal("duskDesktop", {});
  await act(async () => { root.render(createElement(PromptHost, { id: "a" })); });
  await click(q("[data-mac-empty-later]"));
  expect(q("[data-mac-empty]")).toBeNull();
  await act(async () => { root.render(createElement(PromptHost, { id: "b" })); });
  expect(q("[data-mac-empty=b]")).toBeTruthy();
  await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
  expect(q("[data-mac-empty]")).toBeNull();
  await act(async () => { root.render(createElement(PromptHost, { id: "c" })); });
  await act(async () => { q("[data-modal-scrim]")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
  expect(q("[data-mac-empty]")).toBeNull();
  await act(async () => { root.render(createElement(PromptHost, { id: "a" })); });
  expect(q("[data-mac-empty]")).toBeNull();
});

it("a browser with no way to add a server says where to do it instead of an empty page (bug report dr-s489q74m7b)", async () => {
  vi.stubGlobal("duskDesktop", undefined);
  await act(async () => { root.render(createElement(OwnServerSetup, { inline: true, onClose: vi.fn() })); });
  expect(q("[data-setup-command]")).toBeNull();
  expect(q("[data-setup-method=none]")?.textContent).toBe("Add a server of your own from the desktop app on your computer.");
});
