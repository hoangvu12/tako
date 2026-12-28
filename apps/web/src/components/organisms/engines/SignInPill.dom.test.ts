// @vitest-environment happy-dom
import { act, createElement, Fragment, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { OtherDeviceContext } from "@/lib/other-device";
import { BotEditorStore, initialState, type InstanceInfo } from "@/state/store";
import { ConnectPanel, useConnectFlow } from "./SignInPill";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LAPTOP = { id: "laptop", name: "laptop", offline: false };
let root: Root | null, asked: string[], isSignedIn: boolean, list: unknown;

beforeEach(() => {
  setLocale("en");
  [root, asked, isSignedIn, list] = [null, [], false, undefined];
  vi.spyOn(window, "open").mockReturnValue({ opener: null } as unknown as Window);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const address = String(input);
    asked.push(address);
    if (address.includes("/auth/start")) return Response.json({ auth: { phase: "waiting", flowId: "c1", authorizationUrl: "https://claude.com/cai/oauth/authorize" } });
    if (address.includes("/auth/status")) return Response.json({ auth: { phase: "waiting" } });
    if (address.includes("/auth/complete")) isSignedIn = true;
    return Response.json({ instances: list ?? [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription", authentication: { method: "paste-code" }, snapshot: { state: "available", authenticated: isSignedIn } }] });
  });
});
afterEach(async () => { await close(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function SignIn() {
  const flow = useConnectFlow();
  return createElement(Fragment, null,
    createElement("button", { type: "button", onClick: () => flow.start({ tile: "claude", candidates: ["claude"] }) }, "Connect Claude"),
    createElement(ConnectPanel, { flow, name: "Claude", driverKind: "claudeAgent" }));
}
function Page() {
  const [instances, setInstances] = useState<InstanceInfo[]>([]);
  const [store] = useState(() => ({
    state: initialState, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
    dispatch: (action: { type: string; instances?: InstanceInfo[] }) => { if (action.type === "instances") setInstances(action.instances!); },
  }));
  const signedIn = instances.filter(({ snapshot }) => snapshot.authenticated).map(({ displayName }) => `${displayName} is signed in`);
  return createElement(BotEditorStore, { value: store, children: createElement(Fragment, null, createElement(SignIn), signedIn) });
}
async function open(device: typeof LAPTOP | null = null) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root!.render(createElement(OtherDeviceContext, { value: device }, createElement(Page))));
}
async function close() {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
}
const text = () => document.body.textContent ?? "";
const says = (words: string) => vi.waitFor(() => act(async () => expect(text()).toContain(words)));
const press = (words: string) => act(async () => [...document.querySelectorAll("button")].find(({ textContent }) => textContent === words)!.click());

it.each([["this computer", null], ["another computer", LAPTOP]])("signs an AI of %s in there, shows it signed in, and asks nothing when the page only opens", async (_, device) => {
  await open(device);
  await close();
  await open(device);
  expect(asked).toEqual([]);

  await press("Connect Claude");
  await vi.waitFor(() => act(async () => expect(document.querySelector("[data-sign-in=paste] input")).not.toBeNull()));
  const field = document.querySelector<HTMLInputElement>("[data-sign-in=paste] input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "the-code");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => document.querySelector<HTMLFormElement>("[data-sign-in=paste]")!.requestSubmit());
  await says("Claude is signed in");
  expect(asked.filter((address) => address.includes("laptop"))).toEqual(device ? asked : []);
});

it("says in plain words that an answer without a list of AIs did not work", async () => {
  list = "sign in to this network first";
  await open();
  await press("Connect Claude");
  await says("Something went wrong. Try again.");
});
