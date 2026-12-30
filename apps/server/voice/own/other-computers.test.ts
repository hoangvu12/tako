import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { removeTempDir } from "../../testing/cleanup.ts";
import { voicesOfOtherComputers, type OtherComputersParts } from "./other-computers.ts";
import { createOwnVoiceFiles, type SavedVoice } from "./voices.ts";

const ID = "own-ada", NONE = { state: "none" };
const made = (madeAt: number): SavedVoice => ({ id: ID, name: "Ada", madeWith: "pokka-mini", madeAt, agreedAt: 1, language: "en", part: { from: 0, to: 6 }, otherParts: [], words: null, recording: null });
const newer = (madeAt: number) => ({ state: "newer", voice: made(madeAt), sound: "AAAA" });

describe("a voice made on another of the person's computers", () => {
  let dir: string, answers: Record<string, () => Promise<unknown>>, off: Set<string>;
  const filesIn = (folder: string) => createOwnVoiceFiles({ dir: folder, neuttsVoiceMaker: () => "", writeDown: async () => "", log: () => {} });
  const start = () => {
    const link: ReturnType<OtherComputersParts["link"]> = {
      devices: () => Object.keys(answers).map((id) => ({ id, name: id, alwaysOn: true, self: false, online: !off.has(id) })),
      call: async (deviceId, { output }) => output.parse(await answers[deviceId]!()),
      handle: () => {},
    };
    return voicesOfOtherComputers({ dir: path.join(dir, "elsewhere"), link: () => link, here: filesIn(path.join(dir, "here")), filesIn });
  };
  beforeEach(() => { off = new Set(); dir = mkdtempSync(path.join(tmpdir(), "tako-elsewhere-")); });
  afterEach(() => removeTempDir(dir));

  it("is there as soon as one computer brings it, while another one never answers", async () => {
    answers = { asleep: () => new Promise(() => {}), home: async () => newer(1) };
    expect((await start().find(ID))?.get(ID)?.name).toBe("Ada");
  });

  it("is asked for again after a failed try, but not once every computer said it has none", async () => {
    let asked = 0;
    answers = { home: () => { asked += 1; return asked === 1 ? Promise.reject(new Error("cut off")) : Promise.resolve(NONE); } };
    const elsewhere = start();
    for (let at = 0; at < 4; at += 1) expect(await elsewhere.find(ID)).toBeUndefined();
    expect(asked).toBe(2);
    expect(elsewhere.mayBeThere(ID)).toBe(false);
    expect(elsewhere.whyMissing(ID)).toBe("own-voice-gone");
  });

  it("is away while its computer is off, also when all others have none, and is brought once that is back", async () => {
    answers = { home: async () => newer(1), laptop: async () => NONE };
    off.add("home");
    const elsewhere = start();
    for (let at = 0; at < 2; at += 1) expect([await elsewhere.find(ID), elsewhere.whyMissing(ID)]).toEqual([undefined, "own-voice-away"]);
    off.delete("home");
    expect((await elsewhere.find(ID))?.get(ID)?.name).toBe("Ada");
  });

  it("stays deleted when an older answer with the voice comes late", async () => {
    const coming = [async () => newer(1), () => sleep(2_500, newer(2)), async () => NONE];
    let asked = 0;
    answers = { home: () => coming[asked++]!() };
    const elsewhere = start();
    await elsewhere.find(ID);
    elsewhere.changedOn("home");
    await expect.poll(() => asked, { timeout: 5_000 }).toBe(2);
    elsewhere.changedOn("home");
    await sleep(3_000);
    await expect.poll(() => asked, { timeout: 5_000 }).toBe(3);
    await expect.poll(() => elsewhere.holderOf(ID)).toBeUndefined();
  }, 15_000);
});
