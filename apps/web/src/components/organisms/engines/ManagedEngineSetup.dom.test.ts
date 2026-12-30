// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type InstanceInfo } from "@/state/store";
import { ManagedEngineSetup } from "./ManagedEngineSetup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLElement, cancelAnswer: () => Response;
const google = { instanceId: "antigravity", driverKind: "antigravityAgent", displayName: "Antigravity", snapshot: { state: "available", authenticated: false } } as unknown as InstanceInfo;

const press = (label: string) => act(async () => {
  [...host.querySelectorAll("button")].find(({ textContent }) => textContent === label)!.click();
  await new Promise((done) => setTimeout(done, 0));
});
const isSignInOpen = () => host.querySelector("form") !== null;

beforeEach(async () => {
  setLocale("en");
  forgetAnswers();
  vi.stubGlobal("fetch", async (path: string) => path.endsWith("/auth/start")
    ? Response.json({ auth: { phase: "waiting", flowId: "f1", authorizationUrl: "https://accounts.google.com/o/oauth2" } })
    : path.endsWith("/auth/cancel") ? cancelAnswer() : Response.json({}));
  const store = { state: { ...initialState, instances: [google] }, dispatch() {}, refreshInstances: async () => {}, refreshModels: async () => {} } as never;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(BotEditorStore, { value: store, children: createElement(ManagedEngineSetup, { instance: google, signInOnly: true }) })));
  await press("Sign in with Google");
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("keeps the Google sign-in open and says why when it couldn't be cancelled, then closes it on the next press", async () => {
  cancelAnswer = () => { throw new TypeError("Failed to fetch"); };
  await press("Cancel");
  expect(isSignInOpen()).toBe(true);
  expect(host.querySelector("[role=alert]")?.textContent).toContain("Couldn't reach Tako");
  cancelAnswer = () => Response.json({ ok: true });
  await press("Cancel");
  expect(isSignInOpen()).toBe(false);
});

it("closes a Google sign-in the server has already dropped", async () => {
  cancelAnswer = () => Response.json({ error: "No such sign-in" }, { status: 404 });
  await press("Cancel");
  expect(isSignInOpen()).toBe(false);
});
