import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { ModelFile } from "../../local-voice/models.ts";
import { NEUTTS_PROGRAM } from "../../local-voice/neutts-files.ts";
import { POKKA_PROGRAM } from "../../local-voice/pokka-files.ts";
import { LLAMA_SERVER } from "../../local-voice/reverb-files.ts";
import { LocalShelf, NEUTTS, POKKA, POKKA_MINI, REVERB, type LocalModel } from "../../local-voice/shelf.ts";
import { encodeWav, speechLevelDb } from "../../local-voice/wav.ts";
import { programsAlive } from "../stand-in/programs-alive.ts";
import { fourVoicesOn } from "./four-voices.ts";
import { createOnComputerSpeaking } from "./on-computer.ts";
import type { PipedVoice } from "./piped-voice.ts";

const builds = process.env.TAKO_VOICE_BUILDS, sounds = process.env.TAKO_SPOKEN_SOUNDS;
const RATE = 24_000;
const SAYS = { en: "Sure, you have two meetings tomorrow, the first one at ten thirty.", de: "Gerne, morgen hast du zwei Termine, der erste beginnt um halb elf.", vi: "Ngày mai bạn có hai cuộc họp, cuộc họp đầu tiên bắt đầu lúc mười giờ rưỡi." };
const VOICES: ReadonlyArray<readonly [model: LocalModel, program: string, languages: readonly (keyof typeof SAYS)[]]> = [
  [NEUTTS, NEUTTS_PROGRAM, ["en", "de"]], [POKKA_MINI, POKKA_PROGRAM, ["en", "de"]], [POKKA, POKKA_PROGRAM, ["en", "vi"]], [REVERB, LLAMA_SERVER, ["en", "de"]],
];

describe.skipIf(!builds)("the four voices' real programs, downloaded by Tako into a folder with a Vietnamese name", { timeout: 180_000 }, () => {
  let dir: string, shelf: LocalShelf, server: Server, voices: readonly PipedVoice[] = [];

  beforeAll(async () => {
    const built = new Map(["pokka", "neutts"].flatMap((folder) => readdirSync(path.join(builds!, folder)).map((name) => [name, path.join(builds!, folder, name)] as const)));
    built.set("reverb-b13806-LICENSES.txt", path.join(import.meta.dirname, "..", "..", "..", "..", "native", "reverb", "LICENSES.txt"));
    server = createServer((request, response) => response.end(readFileSync(built.get(path.basename(request.url!))!))).listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const inside = new Map<string, number>(JSON.parse(readFileSync(path.join(builds!, "neutts", "built.json"), "utf8")).inside.map((one: { from: string; bytes: number }) => [one.from, one.bytes]));
    const orFromHere = (file: ModelFile): ModelFile => {
      const name = path.basename(file.url), place = built.get(name);
      if (!place) return file;
      const bytes = readFileSync(place);
      return {
        ...file, url: `http://127.0.0.1:${port}/${name}`, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
        ...(file.unzipsTo ? { unzipsTo: { ...file.unzipsTo, bytes: gunzipSync(bytes).length } } : {}),
        ...(file.keepFromArchive ? { keepFromArchive: file.keepFromArchive.map((kept) => ({ ...kept, bytes: inside.get(kept.from)! })) } : {}),
      };
    };
    const fromHere = (model: LocalModel): LocalModel => ({ ...model, files: model.files.map(orFromHere), needs: model.needs.map((files) => files.map(orFromHere)) });
    dir = mkdtempSync(path.join(tmpdir(), "tako-Nguyễn Thị Ánh-"));
    shelf = new LocalShelf({ dir, models: VOICES.map(([model]) => fromHere(model)) });
    await Promise.all(VOICES.map(([{ id }]) => shelf.download(id)));
    process.env.TAKO_FOUR_VOICES = "1";
    voices = fourVoicesOn({ shelf, log: (line) => console.log(line), changed: () => {}, own: { language: async () => undefined, forModel: async () => undefined }, tell: () => {} });
  }, 600_000);

  afterAll(async () => {
    delete process.env.TAKO_FOUR_VOICES;
    server?.close();
    await Promise.all(voices.map((voice) => voice.stop()));
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it.each(VOICES.map((one) => [one[0].id, ...one] as const))("%s speaks in two languages, and is gone when removed", async (id, model, program, languages) => {
    const voice = voices.find(({ model }) => model.id === id)!, service = createOnComputerSpeaking({ shelf, usedWithoutPick: () => id }, voice);
    for (const language of languages) {
      const asked = performance.now(), pieces: Uint8Array[] = [];
      let firstMs = 0;
      for await (const piece of service.speak({ key: "", model: id, voice: "", speed: 1, language, text: SAYS[language], before: "" }, AbortSignal.timeout(60_000))) {
        firstMs ||= performance.now() - asked;
        pieces.push(piece);
      }
      const sound = Buffer.concat(pieces), samples = Float32Array.from({ length: sound.length / 2 }, (_, at) => sound.readInt16LE(at * 2) / 32_768);
      console.log(`${id} ${language}: ${(samples.length / RATE).toFixed(2)} s of sound, the first after ${Math.round(firstMs)} ms, all after ${Math.round(performance.now() - asked)} ms`);
      if (sounds) writeFileSync(path.join(sounds, `${process.platform}-${id}-${language}.wav`), encodeWav(samples, RATE));
      expect(samples.length / RATE).toBeGreaterThan(2.5);
      expect(samples.length / RATE).toBeLessThan(9);
      expect(speechLevelDb(samples, RATE)).toBeGreaterThan(-40);
    }
    console.log(`${id} runs on: ${JSON.stringify(voice.runsOn.state())}`);
    if (process.platform === "darwin" && model !== NEUTTS) expect(voice.runsOn.state()).toMatchObject({ choice: "open", gpu: expect.stringContaining("Apple") });
    expect(programsAlive(program)).toBe(1);
    await voice.stop(() => shelf.remove(id));
    expect(programsAlive(program)).toBe(0);
  });

  it("leaves only what each was told to run on once all four are removed", () => {
    expect(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((one) => one.isFile() && path.basename(one.parentPath) !== "runs-on").map(({ name }) => name)).toEqual([]);
    expect(existsSync(dir)).toBe(true);
  });
});
