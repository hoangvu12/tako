import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { ModelFile } from "../../local-voice/models.ts";
import { LOCAL_MODELS, LocalShelf } from "../../local-voice/shelf.ts";
import { voiceHereStandIn } from "../stand-in/voice-here.ts";
import { modelsToPick, modelUsedHere } from "./models-here.ts";

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });

const PROGRAM: ModelFile = { path: "program", url: "http://127.0.0.1:1/program", bytes: 1, sha256: "" };
function computerWithout(...noBuildOf: readonly string[]) {
  const dir = mkdtempSync(path.join(tmpdir(), "tako-models-here-"));
  folders.push(dir);
  return new LocalShelf({ dir, models: LOCAL_MODELS.map((model) => ({ ...model, needs: noBuildOf.includes(model.pickedAs) ? [[]] : [[PROGRAM]] })) }).list();
}
const namesFor = (part: "hear" | "speak", ...noBuildOf: readonly string[]) => modelsToPick(part, computerWithout(...noBuildOf), { ofCalls: "auto" }).map(({ name }) => name);

describe("the models on this computer to pick from", () => {
  it("are listed with the best first, each once", () => {
    expect(namesFor("hear")).toEqual(["TinyASR", "Moonshine", "Peel"]);
    expect(namesFor("speak")).toEqual(["Phonon", "Kokoro", "NeuTTS Mini 1", "Pokka Mini", "Pokka", "Reverb-TTS"]);
  });

  it("leave out what this computer has no build of", () => {
    expect(namesFor("speak", "phonon", "neutts", "pokka-mini", "pokka", "reverb")).toEqual(["Kokoro"]);
    expect(namesFor("hear", "tinyasr")).toEqual(["Moonshine", "Peel"]);
    expect(namesFor("hear", "peel")).toEqual(["TinyASR", "Moonshine"]);
    expect(namesFor("hear", "tinyasr", "moonshine", "peel")).toEqual([]);
  });

  it("are used without a pick once their files are here, the best of those first, and a download changes nothing before it ends", () => {
    const used = (states: Parameters<typeof voiceHereStandIn>[0] & object) => modelUsedHere("speak", undefined, voiceHereStandIn({ ...states, speaks: ["phonon", "kokoro"] }))!.id;
    expect(used({})).toBe("phonon");
    expect(used({ states: { kokoro: { phase: "ready" } } })).toBe("kokoro");
    expect(used({ states: { kokoro: { phase: "ready" }, phonon: { phase: "downloading", received: 9 } } })).toBe("kokoro");
    expect(used({ states: { kokoro: { phase: "ready" }, phonon: { phase: "ready" } } })).toBe("phonon");
  });

  it.each(["moonshine", "peel"])("leave %s aside while calls are in a language it does not know", (here) => {
    const usedFor = (ofCalls: string) => {
      const onTheShelf = computerWithout().map((model) => (model.id === here ? { ...model, state: { phase: "ready" as const } } : model));
      return modelUsedHere("hear", undefined, { hear: modelsToPick("hear", onTheShelf, { ofCalls }), speak: [], programBytesLeft: () => 0 })!.id;
    };
    expect(["en", "auto", "de"].map(usedFor)).toEqual([here, here, "tinyasr"]);
  });

  it("download only the file of the language that calls use", () => {
    const [tinyAsr] = modelsToPick("hear", computerWithout(), { ofCalls: "auto", ofTheApp: "vi" });
    expect(tinyAsr).toMatchObject({ id: "tinyasr", downloadedAs: "tinyasr-vi", state: { phase: "missing" } });
    expect(tinyAsr!.languages).toEqual(expect.arrayContaining(["en", "vi", "ja"]));
  });

  it.each([
    ["speaks on the processor", undefined, "phonon"],
    ["speaks on the graphics card", { choice: "open", picked: "automatic", now: "gpu", gpu: "Made-up Card" }, "reverb"],
  ] as const)("take Reverb without a pick only where it %s", (_where, runsOn, used) => {
    const shelved = LOCAL_MODELS.map((model) => ({ ...model, bytes: 1, bytesLeft: 0, runsHere: true, state: { phase: model.id === "reverb" ? "ready" as const : "missing" as const } }));
    const speak = modelsToPick("speak", shelved, { ofCalls: "auto" }, () => runsOn);
    expect(modelUsedHere("speak", undefined, { hear: [], speak, programBytesLeft: () => 0 })!.id).toBe(used);
  });
});
