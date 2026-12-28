import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { Mix } from "../../../../packages/shared/voice-presets.ts";
import { voiceHere } from "../../local-voice/host.ts";
import { ModelStore } from "../../local-voice/models.ts";
import { LocalShelf } from "../../local-voice/shelf.ts";
import { createCallVoice } from "./call-voice.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function onAnEmptyComputer(mix: Mix, languages: Readonly<Record<string, string>>) {
  const dir = mkdtempSync(path.join(tmpdir(), "tako-call-voice-"));
  dirs.push(dir);
  const models = new ModelStore({ dir }), shelf = new LocalShelf({ dir });
  const here = (threadId: string) => voiceHere({ models, shelf, spoken: { ofCalls: languages[threadId]! }, runtimeWorks: true });
  return { shelf, voice: createCallVoice({ mix: () => mix, shelf, here, device: () => "Studio PC", canSaySamples: () => false }) };
}

const HEARS_HERE: Mix = { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "deepgram" } };

describe("the voice files a chat's calls need on its computer", () => {
  it.skipIf(process.platform === "darwin" && process.arch === "x64")("are those of the language its bot is called in", () => {
    const { shelf, voice } = onAnEmptyComputer(HEARS_HERE, { english: "en", vietnamese: "vi" });
    const sizeOf = (id: string) => shelf.list().find((model) => model.id === id)!.bytes;
    expect(voice.now("english")).toEqual({ device: "Studio PC", phase: "missing", received: 0, bytes: sizeOf("tinyasr-en-es-it-pt") });
    expect(voice.now("vietnamese")).toMatchObject({ phase: "missing", bytes: sizeOf("tinyasr-vi") });
    expect(sizeOf("tinyasr-vi")).not.toBe(sizeOf("tinyasr-en-es-it-pt"));
  });

  it("cannot run where a picked model has no program for that computer", () => {
    const { voice } = onAnEmptyComputer({ ...HEARS_HERE, hears: { from: "local", model: "a-model-that-is-gone" } }, { chat: "en" });
    expect(voice.now("chat").phase).toBe("cannot-run");
    expect(voice.download("chat").phase).toBe("cannot-run");
  });
});
