// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { RunsOn } from "../../../../../../../packages/shared/own-voices";
import type { OfferedModel, VoiceParts } from "../../../../../../../packages/shared/voice-presets";
import { setLocale } from "@/lib/i18n";
import { StoreProvider } from "@/state/store";
import { useOfferedParts } from "@/state/server-data/voice";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { MixOnTheWire } from "./HearsRow";
import { ListedPartRow } from "./ListedPartRow";
import { RunsOnRow } from "./RunsOnRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const MB = 1_000_000;
const here = (id: string, name: string, languages: string[], bytes: number, more: object = {}): OfferedModel => ({ id, name, languages, onComputer: { downloadedAs: id, bytes, state: { phase: "missing" }, ...more } });
const speakingModels = (runsOn?: RunsOn): OfferedModel[] => [
  { ...here("kokoro", "Kokoro", ["en"], 106 * MB), line: "englishOnly" },
  here("pokka-mini", "Pokka Mini", ["en", "de"], 162 * MB, { copiesVoices: true, state: { phase: "ready" }, runsOn }),
  here("pokka", "Pokka", ["en", "de", "vi"], 497 * MB, { copiesVoices: true }),
  here("reverb", "Reverb-TTS", ["en", "de"], 1_002 * MB, { copiesVoices: true, notForCommercialUse: true, slowWithoutGpu: true }),
];
const PRESET: MixOnTheWire = { id: "mine", name: "Mine", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local", model: "pokka-mini" } }, runs: "in-tako", models: { speaks: "Pokka Mini" }, needs: [] };

let root: Root, asked: unknown[], refuses: boolean, runsOnNow: RunsOn | undefined, speaksWith: string;

const speaks = (): VoiceParts["speaks"] => {
  const models = speakingModels(runsOnNow);
  return [{ from: "local", hasKey: true, rest: "listed", recommended: models[1]!, models }];
};
const modelsHere = () => speakingModels(runsOnNow).map(({ id, name, languages, onComputer }) => ({ id, pickedAs: id, name, part: "speak", languages, bytes: onComputer!.bytes, bytesLeft: 0, state: onComputer!.state, runsHere: true, runsOn: [] }));

function Rows() {
  const offers = useOfferedParts().value?.speaks, preset = { ...PRESET, parts: { ...PRESET.parts, speaks: { from: "local", model: speaksWith } } } as MixOnTheWire;
  return offers ? [createElement(ListedPartRow, { key: "speaks", part: "speaks", preset, offers, onPick: () => {} }), createElement(RunsOnRow, { key: "runs-on", preset, offers: { speaks: offers } })] : null;
}

async function show(runsOn?: RunsOn): Promise<void> {
  runsOnNow = runsOn;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Rows))));
  await settle();
}
const settle = () => act(async () => { for (let turn = 0; turn < 14; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const press = async (target: Element) => { await act(async () => (target as HTMLElement).click()); await settle(); };
const listed = async () => { await press(document.querySelector("[data-voice-part-list]")!); return [...document.querySelectorAll("[role='tree']:not([data-closed]) [role='treeitem']")].map((one) => one.textContent); };
const runsOnRow = () => document.querySelector("[data-voice-runs-on]");
const pickTheCpu = async () => {
  await press(runsOnRow()!.querySelector("button")!);
  await press([...document.querySelectorAll("[role='option']")].find((one) => one.textContent!.startsWith("CPU"))!);
};
const open = (more: Partial<Extract<RunsOn, { choice: "open" }>> = {}): RunsOn => ({ choice: "open", picked: "automatic", now: "gpu", gpu: "GeForce RTX 4070", ...more });

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  [asked, refuses, speaksWith] = [[], false, "pokka-mini"];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const path = String(input);
    if (path === "/api/voice/parts") return Response.json({ thinks: [], hears: [], speaks: speaks() } satisfies VoiceParts);
    if (path === "/api/voice/local") return Response.json({ available: true, size: 0, model: { phase: "ready" }, speeds: { kind: "words" }, voices: [], defaultVoice: "", program: { bytes: 0 }, models: modelsHere() });
    if (init?.method !== "PUT") return new Promise<Response>(() => {});
    const { model, on } = JSON.parse(String(init.body));
    asked.push([path, { model, on }]);
    if (refuses) return Response.json({ error: "No model on this computer is called that." }, { status: 404 });
    runsOnNow = open({ picked: on, now: on === "cpu" ? "cpu" : "gpu" });
    return Response.json({ runsOn: runsOnNow });
  }));
});
afterEach(() => { act(() => root.unmount()); setLocale("en"); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe("the voices on this computer that copy a voice", () => {
  it("say how many languages they speak, what limits them, and a size in GB from 1,000 MB on", async () => {
    await show();
    expect(await listed()).toEqual([
      "KokoroEnglish only106 MBDownload", "Pokka Mini2 languages, copies voices162 MBDownloaded", "Pokka3 languages, copies voices497 MBDownload",
      "Reverb-TTS2 languages, copies voicesNot for commercial useSlow without a GPU1 GBDownload",
    ]);
  });

  it("say whether they speak the person's language when not all of them do", async () => {
    setLocale("vi");
    await show();
    const said = await listed();
    expect(said[1]).toContain("2 ngôn ngữ, không có tiếng Việt, sao chép giọng nói");
    expect(said[2]).toContain("3 ngôn ngữ, có tiếng Việt, sao chép giọng nói");
  });
});

describe("what a voice runs on", () => {
  it("is not shown before it is known", async () => {
    await show();
    expect(runsOnRow()).toBeNull();
  });

  it.each<[string, RunsOn, string]>([
    ["the graphics card by its name", open(), "Now: GPU, GeForce RTX 4070"],
    ["the processor after the graphics card didn't start", open({ now: "cpu", gpuFailed: "did-not-start" }), "Now: CPU, the GPU didn't start"],
    ["the processor after the graphics card stopped", open({ now: "cpu", gpuFailed: "stopped-while-speaking" }), "Now: CPU, the GPU stopped"],
    ["why the graphics card stays free", open({ picked: "cpu", now: "cpu" }), "The GPU stays free for other work."],
    ["that there is no usable graphics card", { choice: "none", why: "no-usable-gpu" }, "This computer has no GPU it can use."],
    ["that the model has no version for one", { choice: "none", why: "model-has-no-gpu-version" }, "It only runs on the CPU."],
  ])("says %s", async (_what, runsOn, line) => {
    await show(runsOn);
    expect(runsOnRow()!.textContent).toContain(`Pokka Mini runs on${line}`);
    expect(runsOnRow()!.querySelector("[role='alert']")).toBeNull();
    expect(runsOnRow()!.querySelector("button") === null).toBe(runsOn.choice === "none");
  });

  it("warns when the person picked the graphics card and it failed", async () => {
    await show(open({ picked: "gpu", now: "cpu", gpuFailed: "did-not-start" }));
    expect(runsOnRow()!.querySelector("[role='alert']")!.textContent).toBe("The GPU didn't start, so the CPU speaks.");
  });

  it("is not shown for a model this computer can't run", async () => {
    speaksWith = "not-offered-here";
    await show(open());
    expect(runsOnRow()).toBeNull();
  });

  it("changes with the person's pick", async () => {
    await show(open());
    await pickTheCpu();
    expect(runsOnRow()!.textContent).toContain("The GPU stays free for other work.");
    expect(runsOnRow()!.querySelector("button")!.textContent).toBe("CPU");
  });

  it("stays as it was when the pick is refused, and says so", async () => {
    refuses = true;
    await show(open());
    await pickTheCpu();
    expect(runsOnRow()!.querySelector("button")!.textContent).toBe("Automatic");
    expect(asked).toEqual([["/api/voice/local/runs-on", { model: "pokka-mini", on: "cpu" }]]);
    expect(runsOnRow()!.querySelector("[role='alert']")).not.toBeNull();
  });
});
