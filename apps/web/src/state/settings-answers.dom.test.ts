// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setVoicePrefs } from "@/lib/voice-input/prefs";
import { FixtureEventSource } from "@/testing/fixture-event-source";
import { StoreProvider, useStore } from "./store";
import { useStorePart } from "./store-part";
import { useStoreRef } from "./store-ref";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settings = (language: string) => ({ language, tts: { configured: true, ready: true, voice: "alloy" }, voiceInput: null, box: { configured: false }, vps: { configured: false, sshAlias: "" } });
const aiList = () => [{ instanceId: "nova", displayName: "Nova", models: { default: "one", options: [{ id: "one", label: "One" }] }, snapshot: { state: "available" } }];

let root: Root;
let dispatch: ReturnType<typeof useStore>["dispatch"];
let drawn: Record<"voice" | "ais" | "language", number>;
let instanceListsHeard: () => number;
let voiceChoicesSent: number;
let serverReachable: boolean;

function Voice() { useStorePart((state) => state.config?.tts); drawn.voice++; return null; }
function Ais() { useStorePart((state) => state.instances); drawn.ais++; return null; }
function Language() {
  const store = useStore();
  dispatch = store.dispatch;
  const ref = useStoreRef();
  instanceListsHeard = () => ref.state().instanceListsHeard;
  drawn.language++;
  return createElement("p", null, store.state.config?.language);
}

const settle = (ms = 0) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const hear = async (action: object) => { await act(async () => dispatch(action as Parameters<typeof dispatch>[0])); await settle(); };

beforeEach(async () => {
  localStorage.clear();
  drawn = { voice: 0, ais: 0, language: 0 };
  voiceChoicesSent = 0;
  serverReachable = true;
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "PATCH" && path === "/api/config") {
      voiceChoicesSent++;
      if (!serverReachable) throw new TypeError("Failed to fetch");
    }
    return new Response("{}", { status: init?.method === "PATCH" ? 200 : 503 });
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Voice), createElement(Ais), createElement(Language))));
  await hear({ type: "configStatus", config: settings("en") });
  await hear({ type: "instances", instances: aiList() });
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ""; });

it("a saved setting draws again only what shows that setting", async () => {
  const before = { ...drawn };
  await hear({ type: "configStatus", config: settings("de") });
  expect(document.body.textContent).toBe("de");
  expect(drawn).toEqual({ ...before, language: before.language + 1 });
});

it("an answer that changes nothing draws nothing again", async () => {
  const before = { ...drawn };
  await hear({ type: "configStatus", config: { ...settings("en"), kind: "config", partNoScreenShows: {} } });
  await hear({ type: "instances", instances: aiList() });
  expect(drawn).toEqual(before);
});

it("counts every list of AIs it hears, also one that changes nothing", async () => {
  const before = instanceListsHeard();
  await hear({ type: "instances", instances: aiList() });
  expect(instanceListsHeard()).toBe(before + 1);
});

it("voice choices the server missed go up again with its next answer, even one that changes nothing", async () => {
  serverReachable = false;
  await act(async () => setVoicePrefs({ language: "fr-FR" }));
  await settle(500);
  expect(voiceChoicesSent).toBe(1);
  serverReachable = true;
  await hear({ type: "configStatus", config: settings("en") });
  await settle(500);
  expect(voiceChoicesSent).toBe(2);
});
