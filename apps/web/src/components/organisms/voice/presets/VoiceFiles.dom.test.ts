// @vitest-environment happy-dom
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { VoicePresets, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import type { LocalModelState, VoiceSettings } from "../../../../../../../packages/shared/voice-services";
import { setLocale } from "@/lib/i18n";
import type { ConfigStatus } from "@/state/config-status";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore } from "@/state/store";
import { SubPageContext } from "@/components/molecules/sub-page";
import { VoiceHome, voiceSubPage } from "@/components/organisms/voice/choose/VoicePages";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const MB = 1_000_000;
const VOICE: VoiceSettings = { callService: "local", dictationHears: null, dictationThrough: "local", language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null, speaks: null };
const ON_THIS_COMPUTER: WirePreset = {
  id: "computer", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } }, runs: "in-tako",
  models: { hears: "Moonshine", thinks: "Claude Haiku 5.5", speaks: "Kokoro" }, needs: [],
} as WirePreset;

interface Here { id: string; pickedAs: string; name: string; part: "hear" | "speak"; languages: string[]; bytes: number; bytesLeft: number; state: LocalModelState }
const here = (id: string, name: string, part: "hear" | "speak", megabytes: number, language = "en", pickedAs = id): Here => ({ id, pickedAs, name, part, languages: [language], bytes: megabytes * MB, bytesLeft: 0, state: { phase: "ready" } });

let root: Root;
let home: { models: Here[]; programBytes: number; removed: string[]; refusesToRemove: boolean; timesAskedWhatIsHere: number };

async function answer(path: string, init?: RequestInit): Promise<Response> {
  const [address, query = ""] = path.split("?");
  if (address === "/api/voice/local" && init?.method === "DELETE") {
    if (home.refusesToRemove) return Response.json({ error: "The voice is still downloading." }, { status: 409 });
    const id = new URLSearchParams(query).get("model") ?? "everything";
    home.removed.push(id);
    if (id === "everything") home.programBytes = 0;
    home.models = home.models.map((model) => (model.id === id ? { ...model, bytesLeft: model.bytes, state: { phase: "missing" } } : model));
    if (home.models.every(({ state }) => state.phase === "missing")) home.programBytes = 0;
    return Response.json({});
  }
  if (address === "/api/voice/local") {
    home.timesAskedWhatIsHere += 1;
    return Response.json({ available: true, size: 185 * MB, model: { phase: "ready" }, speeds: { kind: "words" }, voices: [], defaultVoice: "", program: { bytes: home.programBytes },
      models: home.models.map((model) => ({ ...model, runsOn: [{ path: "program", bytes: 12 * MB, bytesLeft: 0 }] })) });
  }
  if (address === "/api/voice/presets") return Response.json({ inUse: "computer", dictation: { offers: [], now: { hears: { from: "local" }, name: "Moonshine", needs: [] } }, builtIn: [ON_THIS_COMPUTER], own: [] } satisfies VoicePresets);
  if (address === "/api/voice/parts") return Response.json({ thinks: [], hears: [], speaks: [] });
  if (address === "/api/voice/services") return Response.json({ services: [] });
  if (address === "/api/config") return Response.json({ voice: VOICE });
  if (address.startsWith("/api/boot") || address.startsWith("/api/bots") || address.startsWith("/api/events")) return new Promise<Response>(() => {});
  return Response.json({});
}

const settle = () => act(async () => { for (let turn = 0; turn < 14; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });

function Shown() {
  const { state, dispatch } = useStore();
  const [at, setAt] = useState<string | undefined>(undefined);
  useEffect(() => { dispatch({ type: "configStatus", config: { voice: VOICE } as ConfigStatus }); }, [dispatch]);
  if (!state.config) return null;
  return createElement(SubPageContext.Provider, { value: { at, open: (id: string) => setAt(id), back: () => setAt(undefined) } }, at ? voiceSubPage(at) : createElement(VoiceHome, null, null));
}

async function showTheVoicePage(): Promise<void> {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Shown))));
  await settle();
}

const press = async (target: Element) => { await act(async () => (target as HTMLElement).click()); await settle(); };
const opener = () => document.querySelector<HTMLElement>("[data-voice-files-open]")!;
const files = () => [...document.querySelectorAll<HTMLElement>("[data-voice-file]")];
const total = () => document.querySelector("[data-voice-files-total]")?.textContent;
const removeButton = (id: string) => document.querySelector<HTMLElement>(`[data-voice-file="${id}"] button`)!;

beforeEach(() => {
  forgetAnswers();
  setLocale("en");
  home = { models: [here("moonshine", "Moonshine", "hear", 67), here("kokoro", "Kokoro", "speak", 106)], programBytes: 12 * MB, removed: [], refusesToRemove: false, timesAskedWhatIsHere: 0 };
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

const aWhile = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

describe("the Voice page asking what is on this computer", () => {
  it("asks once when it opens and stays quiet while nothing downloads", async () => {
    await showTheVoicePage();
    await aWhile(1600);
    expect(home.timesAskedWhatIsHere).toBe(1);
  });

  it("keeps asking while a model downloads, and stops once the download has ended", async () => {
    home.models = home.models.map((model) => (model.id === "kokoro" ? { ...model, bytesLeft: 60 * MB, state: { phase: "downloading", received: 46 * MB } } : model));
    await showTheVoicePage();
    await aWhile(1600);
    expect(home.timesAskedWhatIsHere).toBeGreaterThanOrEqual(3);
    home.models = home.models.map((model) => ({ ...model, bytesLeft: 0, state: { phase: "ready" } }));
    await aWhile(900);
    const askedUntilItEnded = home.timesAskedWhatIsHere;
    await aWhile(1600);
    expect(home.timesAskedWhatIsHere).toBe(askedUntilItEnded);
  });
});

describe("Voice files", () => {
  it("lists each downloaded model with its own size and what uses it, the program they run on as a line of its own, and a total that is their sum", async () => {
    await showTheVoicePage();
    expect(opener().textContent).toBe("Voice files2 models, 185 MB");
    await press(opener());
    expect(files().map((file) => file.textContent)).toEqual(["MoonshineHears, 67 MB. Used by calls and dictationRemove", "KokoroSpeaks, 106 MB. Used by callsRemove", "Files the models share12 MB. The models need it"]);
    expect(total()).toBe("185 MB in total");
  });

  it("removes one model when asked, keeps the other with the program, and removes the program's line with the last model", async () => {
    await showTheVoicePage();
    await press(opener());
    await press(removeButton("kokoro"));
    expect(home.removed).toEqual(["kokoro"]);
    expect(files().map((file) => file.textContent)).toEqual(["MoonshineHears, 67 MB. Used by calls and dictationRemove", "Files the models share12 MB. The models need it"]);
    expect(total()).toBe("79 MB in total");
    await press(removeButton("moonshine"));
    expect(files()).toEqual([]);
    expect(document.querySelector('[data-settings-block="voice-files"]')!.textContent).toContain("No models downloaded yet.");
  });

  it("names the language where two downloaded models share a name, and leaves out a model that is not here", async () => {
    home.models = [here("tinyasr-en", "TinyASR", "hear", 33, "en", "tinyasr"), here("tinyasr-vi", "TinyASR", "hear", 37, "vi", "tinyasr"), { ...here("kokoro", "Kokoro", "speak", 106), bytesLeft: 106 * MB, state: { phase: "missing" } }];
    await showTheVoicePage();
    expect(opener().textContent).toBe("Voice files2 models, 82 MB");
    await press(opener());
    expect(files().map((file) => file.textContent)).toEqual(["TinyASR, EnglishHears, 33 MBRemove", "TinyASR, VietnameseHears, 37 MBRemove", "Files the models share12 MB. The models need it"]);
  });

  it("lets the person remove the program the models run on when no model is left beside it", async () => {
    home.models = home.models.map((model) => ({ ...model, bytesLeft: model.bytes, state: { phase: "missing" } }));
    await showTheVoicePage();
    expect(opener().textContent).toBe("Voice filesNo models downloaded yet.");
    await press(opener());
    expect(files().map((file) => file.textContent)).toEqual(["Files the models share12 MBRemove"]);
    expect(total()).toBe("12 MB in total");
    await press(removeButton("program"));
    expect(home.removed).toEqual(["everything"]);
  });

  it("says why when a model cannot be removed, and keeps it listed", async () => {
    home.refusesToRemove = true;
    await showTheVoicePage();
    await press(opener());
    await press(removeButton("kokoro"));
    expect(document.querySelector('[data-settings-block="voice-files"] [role="alert"]')!.textContent).toBe("The voice is still downloading.");
    expect(files()).toHaveLength(3);
  });
});
