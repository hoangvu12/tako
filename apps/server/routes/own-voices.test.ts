import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { OwnVoicesAndWorks } from "../../../packages/shared/own-voices.ts";
import { encodeWav } from "../local-voice/wav.ts";
import { launchRestartableServer, type RestartableServer } from "../testing/restartable-server.ts";
import type { SavedVoice } from "../voice/own/voices.ts";
import type { SavedWork } from "../voice/own/works.ts";
import { SPOKEN_RATE } from "../voice/speaking/contract.ts";

const PRESSED = { "sec-fetch-site": "same-origin" };
const SOUND = Buffer.from(encodeWav(Float32Array.from({ length: 8 * SPOKEN_RATE }, (_, at) => Math.sin(at / 20) / 2), SPOKEN_RATE));
const RECORDING = { name: "voice note.m4a", seconds: 8, bars: [0.5], read: false, noisy: false }, PART = { from: 0, to: 6 };
const FAILED: SavedWork = {
  id: "work-failed", name: "Ada", model: "pokka-mini", at: "failed", failed: "offline", recording: RECORDING, sentence: null, language: "en", parts: [PART], part: PART, isPartPicked: false, words: null,
  agreedAt: 1, callsFollow: true, keepRecording: true, dictation: null, voiceId: null, askedBy: null, forBot: null, newsOwedSince: null,
};
const ARABIC: SavedVoice = { id: "own-arabic", name: "Omar", madeWith: "pokka-mini", madeAt: 4, agreedAt: 3, language: "ar", part: PART, otherParts: [], words: null, recording: RECORDING };
const NOBODY_SAID_YES: SavedWork = { ...FAILED, id: "work-waits", at: "waiting-for-yes", failed: undefined, agreedAt: null, callsFollow: false };
const MADE: SavedVoice = { id: "own-ada", name: "Ada", madeWith: "pokka-mini", madeAt: 2, agreedAt: 1, language: "en", part: PART, otherParts: [], words: null, recording: RECORDING };

describe("the voices a person makes", { timeout: 60_000 }, () => {
  let server: RestartableServer;
  const ask = async (method: string, place = "", { body, headers }: { body?: unknown; headers?: Record<string, string> } = {}) => {
    const answer = await fetch(`${server.url}/api/voice/own${place}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: answer.status, body: await answer.json() };
  };
  const all = async () => (await ask("GET")).body as OwnVoicesAndWorks;
  const inside = (...parts: string[]) => path.join(server.dataDir, "own-voices", ...parts);
  const keep = (folder: string, file: string, saved: object, sound: string) => {
    mkdirSync(inside(folder), { recursive: true });
    writeFileSync(inside(folder, file), JSON.stringify(saved));
    writeFileSync(inside(folder, sound), SOUND);
  };
  const yes = { name: "Ada", model: "pokka-mini", speakerAgreed: true, keepRecording: true };

  beforeAll(async () => {
    server = await launchRestartableServer({ env: { TAKO_NO_TEST_BOTS: "1", TAKO_FOUR_VOICES: "1" } });
    await server.stop();
    for (const work of [FAILED, NOBODY_SAID_YES]) keep(path.join("works", work.id), "work.json", work, "plain.wav");
    keep(path.join("voices", MADE.id), "voice.json", MADE, "recording.wav");
    for (const [folder, file] of [["voices/own-torn", "voice.json"], ["works/work-torn", "work.json"]] as const) {
      mkdirSync(inside(folder), { recursive: true });
      writeFileSync(inside(folder, file), "{");
    }
    await server.start();
  }, 60_000);
  afterAll(async () => { await server?.close(); });

  it("are there after a restart, with what each model still has to download", async () => {
    const { voices: [voice], works: [work, ...others] } = await all();
    expect(voice).toEqual({ id: MADE.id, name: "Ada", madeWith: "pokka-mini", madeAt: MADE.madeAt, worksWith: ["neutts", "pokka-mini", "pokka", "reverb"], recording: { name: RECORDING.name, seconds: 8 }, usedBy: [] });
    expect(work).toMatchObject({ id: FAILED.id, state: { phase: "failed", why: "offline" }, recording: RECORDING });
    expect(others).toEqual([]);
    expect(readdirSync(inside("works")), "a recording nobody said yes to does not outlive a restart").toEqual([FAILED.id, "work-torn"]);
    for (const { missing } of work!.models) expect(missing.parts.reduce((sum, { bytes }) => sum + bytes, 0)).toBeGreaterThanOrEqual(missing.bytes);
    expect(work!.models.find(({ id }) => id === "pokka-mini")!.dictation).toEqual({ state: "not-needed" });
  });

  it("are made only by a person's press, whatever a bot sends", async () => {
    expect((await ask("POST", `/works/${FAILED.id}/make`, { body: yes })).status).toBe(403);
    expect((await ask("POST", `/works/${FAILED.id}/make`, { body: yes, headers: PRESSED })).status, "this one no longer waits for a yes").toBe(409);
    expect(readdirSync(inside("voices")).toSorted()).toEqual([MADE.id, "own-torn"]);
  });

  it("need the tick that the speaker agreed, from the person too", async () => {
    expect((await ask("POST", `/works/${FAILED.id}/make`, { body: { ...yes, speakerAgreed: false }, headers: PRESSED })).status).toBe(400);
  });

  it("let a part of the recording be heard, and nothing past a wrong one", async () => {
    const heard = await fetch(`${server.url}/api/voice/own/works/${FAILED.id}/sound?from=1&to=3`);
    expect([heard.status, (await heard.arrayBuffer()).byteLength]).toEqual([200, 44 + 2 * 2 * SPOKEN_RATE]);
    const whole = await fetch(`${server.url}/api/voice/own/works/${FAILED.id}/sound`);
    expect(Buffer.from(await whole.arrayBuffer()).equals(SOUND)).toBe(true);
    expect((await ask("GET", `/works/${FAILED.id}/sound?from=3&to=1`)).status).toBe(400);
  });

  it("don't work with a model that can't copy a voice in their language", async () => {
    keep(path.join("voices", ARABIC.id), "voice.json", ARABIC, "recording.wav");
    expect((await all()).voices.find(({ id }) => id === ARABIC.id)!.worksWith).toEqual(["pokka-mini", "pokka", "reverb"]);
    expect((await ask("DELETE", `/${ARABIC.id}`)).status).toBe(200);
  });

  it("take a new name, and leave the bot that spoke with one when they are deleted", async () => {
    const { bots: [bot] } = await (await fetch(`${server.url}/api/bots`)).json() as { bots: { id: string; name: string }[] };
    const voicesOf = async () => ((await (await fetch(`${server.url}/api/bots`)).json()) as { bots: { id: string; voices?: object }[] }).bots.find(({ id }) => id === bot!.id)!.voices;
    const pick = (voices: object) => fetch(`${server.url}/api/bots/${bot!.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ voices }) });
    await pick({ own: MADE.id, kokoro: "af_bella" });
    expect((await ask("PATCH", `/${MADE.id}`, { body: { name: "Grandma" } })).body).toMatchObject({ name: "Grandma", usedBy: [{ botId: bot!.id, name: bot!.name }] });
    await pick({ neutts: "wei" });
    expect(await voicesOf()).toEqual({ kokoro: "af_bella", neutts: "wei" });
    await pick({ own: MADE.id });
    expect((await ask("DELETE", `/${MADE.id}`)).status).toBe(200);
    expect(await voicesOf()).toEqual({ kokoro: "af_bella", neutts: "wei" });
    expect(existsSync(inside("voices", MADE.id))).toBe(false);
    expect((await ask("DELETE", `/${MADE.id}`)).status).toBe(404);
  });

  it("leave nothing of a recording that is cancelled", async () => {
    expect((await ask("DELETE", `/works/${FAILED.id}`)).status).toBe(200);
    expect(readdirSync(inside("works"))).toEqual(["work-torn"]);
    expect(await all()).toEqual({ voices: [], works: [] });
  });
});
