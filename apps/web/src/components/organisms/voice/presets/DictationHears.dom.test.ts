// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { OfferedModel, VoicePresets } from "../../../../../../../packages/shared/voice-presets";
import type { VoiceSettings } from "../../../../../../../packages/shared/voice-services";
import { setLocale } from "@/lib/i18n";
import type { ConfigStatus } from "@/state/config-status";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore } from "@/state/store";
import { DictationHears } from "./DictationHears";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const MB = 1_000_000;
const VOICE: VoiceSettings = { callService: null, speaks: null, dictationHears: null, dictationThrough: null, language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null };
const PARAKEET: OfferedModel = { id: "parakeet", name: "Parakeet", languages: ["en"], line: "englishOnly", onComputer: { downloadedAs: "parakeet", bytes: 670 * MB, state: { phase: "missing" } } };
const NOTHING_HEARS: VoicePresets = { inUse: null, builtIn: [], own: [], dictation: { now: null, offers: [{ from: "local", hasKey: true, rest: "listed", recommended: PARAKEET, models: [PARAKEET] }] } };
const REFUSAL = "There is not enough space on this computer.";

let root: Root, isLineDown: boolean, isDownloadRefused: boolean;

async function answer(path: string, init?: RequestInit): Promise<Response> {
  if (path === "/api/voice/settings") {
    if (isLineDown) throw new TypeError("Failed to fetch");
    return Response.json({ voice: { ...VOICE, ...JSON.parse(String(init!.body)) as Partial<VoiceSettings> } });
  }
  if (path === "/api/voice/local/prepare") {
    if (isLineDown) throw new TypeError("Failed to fetch");
    return isDownloadRefused ? Response.json({ error: REFUSAL }, { status: 409 }) : Response.json({});
  }
  if (path.startsWith("/api/boot") || path.startsWith("/api/bots") || path.startsWith("/api/events")) return new Promise<Response>(() => {});
  if (path === "/api/voice/local") return Response.json({ available: true, size: 0, model: { phase: "missing" }, speeds: { kind: "words" }, voices: [], defaultVoice: "", program: { bytes: 0 }, models: [{ id: "parakeet", pickedAs: "parakeet", bytes: 670 * MB, bytesLeft: 670 * MB, state: { phase: "missing" }, runsOn: [] }] });
  return Response.json({});
}
const settle = () => act(async () => { for (let turn = 0; turn < 14; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const press = async (target: Element) => { await act(async () => (target as HTMLElement).click()); await settle(); };

function Page() {
  const { state, dispatch } = useStore();
  useEffect(() => { dispatch({ type: "configStatus", config: { voice: VOICE } as ConfigStatus }); }, [dispatch]);
  return state.config ? createElement(DictationHears, { presets: NOTHING_HEARS, besideALiveVoice: false }) : null;
}
async function pickParakeet(): Promise<void> {
  await press(document.querySelector("[data-voice-part-list]")!);
  await press([...document.querySelectorAll("[role='treeitem']")].find((one) => one.textContent!.startsWith("Parakeet"))!);
}

beforeEach(async () => {
  forgetAnswers();
  setLocale("en");
  [isLineDown, isDownloadRefused] = [false, false];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Page))));
  await settle();
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

it("says why the model picked for dictation could not be downloaded, until the next try starts", async () => {
  isDownloadRefused = true;
  await pickParakeet();
  expect(document.body.textContent).toContain(REFUSAL);
  isDownloadRefused = false;
  await press(document.querySelector("[data-voice-part-download]")!);
  expect(document.body.textContent).not.toContain(REFUSAL);
});

it("says that Tako couldn't be reached when the pick got nowhere", async () => {
  isLineDown = true;
  await pickParakeet();
  expect(document.body.textContent).toContain("Couldn't reach Tako");
});
