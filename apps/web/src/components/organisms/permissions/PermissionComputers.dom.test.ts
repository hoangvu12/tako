// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { ComputerUseView } from "../../../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { ComputersGroup } from "./PermissionComputers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const device = (id: string, name: string, more: Partial<WireDevice> = {}): WireDevice => ({ id, name, self: false, online: true, alwaysOn: false, platform: "win32", ...more });

let root: Root;
let devices: WireDevice[];
let views: Record<string, ComputerUseView>;
let sent: { path: string; body: unknown }[];
let refused: boolean;
beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  devices = [device("studio", "Studio PC", { self: true }), device("laptop", "Travel laptop"), device("attic", "Attic server", { online: false, platform: "linux" })];
  views = { studio: { unavailable: null, may: "ask" }, laptop: { unavailable: "no-app", may: "always" } };
  [sent, refused] = [[], false];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path === "/api/devices") return Response.json({ tailnet: true, devices });
    const id = path.split("/").at(-1)!;
    if (init?.method !== "PUT") return Response.json(views[id]);
    if (refused) return Response.json({ error: "Travel laptop didn't answer." }, { status: 503 });
    const body = JSON.parse(String(init.body)) as { may: ComputerUseView["may"] };
    sent.push({ path, body });
    return Response.json(views[id] = { ...views[id]!, may: body.may });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
async function show() {
  await act(async () => root.render(createElement(ComputersGroup)));
  await settle();
}
const seen = (row: Element) => {
  const shown = row.cloneNode(true) as Element;
  shown.querySelectorAll("textarea").forEach((hidden) => hidden.remove());
  return shown.textContent;
};
const rows = () => [...document.querySelectorAll("[data-setting-row]")].map(seen);
const pill = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("[role=combobox]")].find((one) => one.getAttribute("aria-label") === name);
const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];
const pick = async (name: string, choice: string) => {
  await act(async () => pill(name)!.click());
  await act(async () => options().find((option) => option.textContent!.startsWith(choice))!.click());
  await settle();
};

it("lists each of the person's computers with its state and its one choice, and none for a computer that is off", async () => {
  await show();
  expect(document.body.textContent).toContain("Whether bots may run commands, open files and use the screen there. The same for every bot.");
  expect(rows()).toEqual(["Studio PCThis computerAsk every time", "Travel laptopOnlineAlways allow", "Attic serverOffline"]);
  expect(pill("Attic server")).toBeUndefined();
});

it("offers the three choices, each with the line that says what bots do there", async () => {
  await show();
  await act(async () => pill("Studio PC")!.click());
  expect(options().map((option) => option.textContent)).toEqual([
    "Always allowBots work there without asking.",
    "Ask every timeA card asks once in each chat before a bot starts there.",
    "Never allowNo bot goes there unless you start it, in Full access too.",
  ]);
});

it("saves a new choice on that computer and shows it", async () => {
  await show();
  await pick("Travel laptop", "Never allow");
  expect(sent).toEqual([{ path: "/api/computer-use/laptop", body: { may: "never" } }]);
  expect(pill("Travel laptop")!.textContent).toBe("Never allow");
});

it("goes back to what it was, with the reason, when the computer didn't take the change", async () => {
  refused = true;
  await show();
  await pick("Travel laptop", "Never allow");
  expect(pill("Travel laptop")!.textContent).toBe("Always allow");
  expect(document.querySelector("[role=alert]")!.textContent).toBe("Travel laptop didn't answer.");
});

it("says a computer on an older Tako needs an update, with no choice to change", async () => {
  views.laptop = { unavailable: "older-version", may: null };
  await show();
  expect(rows()[1]).toBe("Travel laptopNeeds a Tako update");
});
