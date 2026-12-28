// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { OfferedModel, PartOffer } from "../../../../../../../packages/shared/voice-presets";
import type { DictationServiceId, LocalModelState } from "../../../../../../../packages/shared/voice-services";
import { setLocale } from "@/lib/i18n";
import { StoreProvider } from "@/state/store";
import type { MixOnTheWire } from "./HearsRow";
import { ListedPartRow } from "./ListedPartRow";
import type { PartPick } from "./part-list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const MB = 1_000_000;
const MISSING = { phase: "missing" } as const, READY = { phase: "ready" } as const, HALF_WAY = { phase: "downloading", received: 12 * MB } as const;
const FILES = [
  { id: "tinyasr-en-es-it-pt", languages: ["en", "es", "it", "pt"], bytes: 32 * MB }, { id: "tinyasr-vi", languages: ["vi"], bytes: 37 * MB },
  { id: "tinyasr-ja", languages: ["ja"], bytes: 39 * MB }, { id: "tinyasr-en-km", languages: ["en", "km"], bytes: 33 * MB },
] as const;
type FileId = (typeof FILES)[number]["id"];

let root: Root;
let states: Record<FileId, LocalModelState>, asked: string[], picks: PartPick[];

async function answer(path: string, init?: RequestInit): Promise<Response> {
  if (path.startsWith("/api/voice/local/")) {
    const { model } = JSON.parse(String(init!.body)) as { model: FileId };
    asked.push(`${path.split("/").at(-1)} ${model}`);
    states[model] = path.endsWith("prepare") ? { phase: "downloading", received: 0 } : MISSING;
  }
  if (path.startsWith("/api/voice/local")) {
    return Response.json({ available: true, size: 0, model: MISSING, speeds: { kind: "words" }, voices: [], defaultVoice: "", program: { bytes: 0 },
      models: FILES.map((file) => ({ ...file, pickedAs: "tinyasr", name: "TinyASR", part: "hear", runsHere: true, bytesLeft: file.bytes, state: states[file.id], runsOn: [{ path: "program", bytes: MB, bytesLeft: 0 }] })) });
  }
  return new Promise<Response>(() => {});
}

const tinyAsr = (): OfferedModel => ({ id: "tinyasr", name: "TinyASR", line: "smallManyLanguages", onComputer: { downloadedAs: "tinyasr-en-es-it-pt", bytes: 32 * MB, state: states["tinyasr-en-es-it-pt"] } });
const MOONSHINE: OfferedModel = { id: "moonshine", name: "Moonshine", line: "englishOnly", onComputer: { downloadedAs: "moonshine", bytes: 67 * MB, state: MISSING } };

const settle = () => act(async () => { for (let turn = 0; turn < 14; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const press = async (target: Element) => { await act(async () => (target as HTMLElement).click()); await settle(); };
const list = () => document.querySelector<HTMLElement>("[role='tree']:not([data-closed])");
const rows = () => [...list()!.querySelectorAll<HTMLElement>("[role='treeitem']")];
const said = () => rows().map((one) => one.textContent);
const row = (startsWith: string) => rows().find((one) => one.textContent!.startsWith(startsWith))!;
const key = async (name: string) => { await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })); }); await settle(); };

async function openTheListWith(picked: "tinyasr" | "moonshine") {
  const preset: MixOnTheWire = { id: "mine", name: "Mine", parts: { hears: { from: "local", model: picked }, thinks: { by: "tako" }, speaks: { from: "local" } }, runs: "in-tako", models: { hears: picked === "tinyasr" ? "TinyASR" : "Moonshine" }, needs: [] };
  const offers: PartOffer<DictationServiceId>[] = [{ from: "local", hasKey: true, rest: "listed", recommended: tinyAsr(), models: [tinyAsr(), MOONSHINE] }];
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(ListedPartRow, { part: "hears", preset, offers, onPick: (pick) => { picks.push(pick); } }))));
  await settle();
  await press(document.querySelector("[data-voice-part-list]")!);
}

beforeEach(() => {
  setLocale("en");
  [asked, picks] = [[], []];
  states = { "tinyasr-en-es-it-pt": READY, "tinyasr-vi": HALF_WAY, "tinyasr-ja": MISSING, "tinyasr-en-km": MISSING };
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

const MOONSHINES_ROW = "MoonshineEnglish only67 MBDownload";
const FOLDED = "TinyASRSmall, many languages32 MB a languageDownloaded", OPEN = "TinyASRSmall, many languages32 MB a language";
const HERE = "English, Spanish, Italian, Portuguese32 MBDownloaded", COMING = "Vietnamese12 of 37 MBCancel";

describe("the languages of a model on this computer", () => {
  it("show under the model that is in use when its row is pressed, and fold away again", async () => {
    await openTheListWith("tinyasr");
    expect(said()).toEqual([FOLDED, MOONSHINES_ROW]);
    await press(row("TinyASR"));
    expect(said()).toEqual([OPEN, HERE, COMING, "Add a language2 to pick from", MOONSHINES_ROW]);
    expect(picks).toEqual([]);
    await press(row("TinyASR"));
    expect(said()).toEqual([FOLDED, MOONSHINES_ROW]);
  });

  it("show at once when the model is picked, and the list stays open", async () => {
    await openTheListWith("moonshine");
    await press(row("TinyASR"));
    expect(picks).toEqual([{ from: "local", model: "tinyasr" }]);
    expect(said()).toContain(COMING);
  });

  it("add one by its name, with its size, and only that file downloads", async () => {
    await openTheListWith("tinyasr");
    await press(row("TinyASR"));
    await press(row("Add a language"));
    expect(said().slice(3, 6)).toEqual(["Add a language2 to pick from", "Japanese39 MBDownload", "Khmer33 MBDownload"]);
    await press(row("Japanese"));
    expect(asked).toEqual(["prepare tinyasr-ja"]);
    expect(said()).toEqual([OPEN, HERE, COMING, "Japanese0 of 39 MBCancel", "Add a language1 to pick from", MOONSHINES_ROW]);
  });

  it("stop downloading with Cancel, and not with a press beside it", async () => {
    await openTheListWith("tinyasr");
    await press(row("TinyASR"));
    await press(row("Vietnamese"));
    expect(asked).toEqual([]);
    await press(row("Vietnamese").querySelector("[data-voice-part-list-cancel]")!);
    expect(asked).toEqual(["cancel tinyasr-vi"]);
    expect(said()).toEqual([OPEN, HERE, "Add a language3 to pick from", MOONSHINES_ROW]);
  });

  it("are left alone in the phone app: a press picks the model, and nothing downloads", async () => {
    document.documentElement.dataset.mobileApp = "1";
    try {
      await openTheListWith("moonshine");
      await press(row("TinyASR"));
      expect(picks).toEqual([{ from: "local", model: "tinyasr" }]);
      expect(list()).toBeNull();
      expect(asked).toEqual([]);
    } finally {
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it("are reached and left with the arrow keys", async () => {
    await openTheListWith("tinyasr");
    for (const name of ["ArrowRight", "End", "ArrowUp", "ArrowRight", "ArrowRight", "Enter"]) await key(name);
    expect(asked).toEqual(["prepare tinyasr-ja"]);
    await key("ArrowLeft");
    await key("ArrowLeft");
    expect(said()).toEqual([FOLDED, MOONSHINES_ROW]);
  });
});
