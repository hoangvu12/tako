import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Mix } from "../../../../packages/shared/voice-presets.ts";
import type { LocalModelState } from "../../../../packages/shared/voice-services.ts";
import { KOKORO, LocalShelf, PHONON } from "../../local-voice/shelf.ts";
import { createVoiceProcess, type VoiceProcess } from "../../local-voice/voice-process.ts";
import { saysSamplesHere } from "../samples/on-computer.ts";
import { createVoiceSamples } from "../samples/samples.ts";
import { piecesFor, type Told, type Trouble } from "../stand-in/speaking-program.ts";
import { voiceHereStandIn } from "../stand-in/voice-here.ts";
import type { Spoken } from "./contract.ts";
import { createPhonon, type Phonon, type PhononFiles } from "./phonon.ts";
import { createSpeakingServices } from "./registry.ts";

const PROGRAM = fileURLToPath(new URL("../stand-in/speaking-program.ts", import.meta.url));
const VOICES = [
  { voice_id: "easton", name: "Easton", language: "en", description: "Calm", filename: "voices/easton.safetensors" },
  { voice_id: "nele", name: "Nele", language: "de", filename: "voices/nele.safetensors" },
  { voice_id: "zoey", name: "Zoey", language: "en", filename: "voices/zoey.safetensors" },
];
const TEXT = "The build is green.";
const WAV_HEADER = 44;

let dir: string, tells: string;
const running: Array<Phonon | VoiceProcess> = [];
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "tako-on-computer-"));
  tells = path.join(dir, "told.jsonl");
  for (const folder of ["model", "voices/voices"]) mkdirSync(path.join(dir, folder), { recursive: true });
  for (const { filename } of VOICES) writeFileSync(path.join(dir, "voices", filename), "");
  for (const file of ["model.q8.gguf", "config.json", "tokenizer.json", "default-voice.safetensors"]) writeFileSync(path.join(dir, "model", file), "");
  for (const model of ["kokoro", "phonon"]) writeFileSync(path.join(dir, `${model}.model`), "whole");
  writeFileSync(path.join(dir, "voices", "voices.jsonl"), VOICES.map((voice) => JSON.stringify(voice)).join("\n"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(running.splice(0).map((one) => one.stop()));
  rmSync(dir, { recursive: true, force: true });
});

const told = (): Told[] => existsSync(tells) ? readFileSync(tells, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
const toldOf = <Type extends Told["type"]>(type: Type) => told().filter((one): one is Extract<Told, { type: Type }> => one.type === type);
const isAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const programsAlive = () => toldOf("started").filter(({ pid }) => isAlive(pid)).length;
const linesOpen = () => toldOf("opened").length - toldOf("closed").length;

const files = (trouble: Trouble = "none"): PhononFiles => ({ command: [process.execPath, PROGRAM, "--tells", tells, "--trouble", trouble], modelFolder: path.join(dir, "model"), voicesFolder: path.join(dir, "voices") });

function kokoroThat(body: string): VoiceProcess {
  const entry = path.join(dir, "worker.mjs");
  writeFileSync(entry, `import { appendFileSync } from "node:fs";
    process.on("message", async (request) => { appendFileSync(${JSON.stringify(path.join(dir, "kokoro.jsonl"))}, JSON.stringify(request) + "\\n"); ${body} });
    process.on("disconnect", () => process.exit(0));`);
  const engine = createVoiceProcess({ modelDir: dir, entry });
  running.push(engine);
  return engine;
}
const kokoroHeard = () => readFileSync(path.join(dir, "kokoro.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
const SPEAKS = "process.send({ id: request.id, ok: true, value: new Float32Array([0, 0.5, -0.5, 1, -1, 2]) });";
const KOKORO_SOUND = Buffer.from(Int16Array.from([0, 16_384, -16_383, 32_767, -32_767, 32_767]).buffer);

function onComputer({ phonon = createPhonon(files()), kokoro = kokoroThat(SPEAKS), usedWithoutPick = "phonon" }: { phonon?: Phonon; kokoro?: VoiceProcess; usedWithoutPick?: string } = {}) {
  running.push(phonon);
  const shelf = new LocalShelf({ dir, models: [KOKORO, PHONON].map((model) => ({ ...model, files: [{ path: `${model.id}.model`, url: "", bytes: 5, sha256: "" }], needs: [] })) });
  return createSpeakingServices({}, { phonon, kokoro, shelf, usedWithoutPick: () => usedWithoutPick }).find(({ id }) => id === "local")!;
}
const sentence = (more: Partial<Spoken> = {}): Spoken => ({ key: "", model: "phonon", voice: "", speed: 1, language: "en", text: TEXT, before: "", ...more });
type Service = ReturnType<typeof onComputer>;
const speak = (service: Service, more: Partial<Spoken> = {}, signal = AbortSignal.timeout(20_000)) => service.speak(sentence(more), signal)[Symbol.asyncIterator]();

async function restOf(sound: AsyncIterator<Uint8Array>): Promise<Buffer> {
  const pieces: Uint8Array[] = [];
  for (let next = await sound.next(); !next.done; next = await sound.next()) pieces.push(next.value);
  return Buffer.concat(pieces);
}
const refusalOf = (sound: AsyncIterator<Uint8Array>): Promise<unknown> => restOf(sound).then(() => null, (error: unknown) => error);
const isOpenAt = (host: string, port: number) => new Promise<boolean>((resolve) => {
  const socket = connect({ host, port, timeout: 1_000 });
  const say = (open: boolean) => () => { socket.destroy(); resolve(open); };
  socket.once("connect", say(true)).once("timeout", say(false)).once("error", say(false));
});

describe("the voices on this computer", { timeout: 30_000 }, () => {
  it("offers both, and starts nothing for it", async () => {
    const service = onComputer(), signal = AbortSignal.timeout(5_000);
    expect((await service.models.read("", signal)).map(({ name }) => name)).toEqual(["Phonon", "Kokoro"]);
    const namesFor = async (model: string) => (await service.voices("", signal, model)).map(({ name }) => name);
    expect(await namesFor("phonon")).toEqual(["Easton", "Zoey"]);
    expect(await namesFor("kokoro")).toEqual(expect.arrayContaining(["Heart", "George"]));
    expect([service.voiceList("kokoro"), service.voiceList("phonon")]).toEqual(["kokoro", "phonon"]);
    expect(await service.checkKey("", signal)).toEqual({ ok: true });
    expect(told()).toEqual([]);
  });

  it.each([
    ["phonon", () => onComputer({ phonon: createPhonon(files("ends-at-start")) })],
    ["kokoro", () => onComputer({ kokoro: kokoroThat("process.send({ id: request.id, ok: false, error: 'no such file' });") })],
  ])("asks for the download when %s fails because its files are gone", async (model, service) => {
    rmSync(path.join(dir, `${model}.model`));
    expect(await refusalOf(speak(service(), { model }))).toMatchObject({ name: "CallRefused", why: "service", because: { need: { kind: "download", model, bytes: 5 } } });
  });

  it("holds calls in English only", () => {
    expect(["kokoro", "phonon"].map((model) => onComputer().languages!(model, ""))).toEqual([["en"], ["en"]]);
  });

  it("speaks with Phonon until Kokoro is picked", async () => {
    const kokoro = kokoroThat("process.send({ id: request.id, ok: false, error: 'not picked' });");
    expect((await restOf(speak(onComputer({ kokoro }), { model: undefined }))).byteLength).toBeGreaterThan(0);
  });

  it("speaks with the one whose files are here while none is picked", async () => {
    const kokoro = kokoroThat(SPEAKS), service = onComputer({ kokoro, usedWithoutPick: "kokoro" });
    expect(service.voiceList(undefined)).toBe("kokoro");
    expect(await restOf(speak(service, { model: undefined, voice: "am_michael" }))).toEqual(KOKORO_SOUND);
  });
});

describe("Phonon", { timeout: 30_000 }, () => {
  it("hands over exactly the sound that was made, from one program for all sentences", async () => {
    const service = onComputer();
    for (const text of [TEXT, "And the tests pass."]) expect((await restOf(speak(service, { text }))).equals(Buffer.concat(piecesFor(text)))).toBe(true);
    await expect.poll(linesOpen).toBe(0);
    expect(toldOf("started")).toHaveLength(1);
  });

  it("starts one program for sentences that come together", async () => {
    const service = onComputer(), texts = ["One.", "Two.", "Three."];
    const sounds = await Promise.all(texts.map((text) => restOf(speak(service, { text }))));
    expect(sounds.every((sound, at) => sound.equals(Buffer.concat(piecesFor(texts[at]!))))).toBe(true);
    expect(toldOf("started")).toHaveLength(1);
  });

  it("speaks with the picked voice, and with the first it offers when that is not its", async () => {
    const service = onComputer();
    for (const voice of ["zoey", "af_heart", ""]) await restOf(speak(service, { voice }));
    expect(toldOf("asked").map(({ voice }) => voice)).toEqual(["zoey", "easton", "easton"]);
  });

  it("says a voice's sentence for its play button once its files are here", async () => {
    const speaking = [onComputer()], mix: Mix = { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } };
    const withPhonon = (state: LocalModelState) => saysSamplesHere({ mix, speaking, here: voiceHereStandIn({ speaks: ["phonon", "kokoro"], states: { phonon: state } }) });
    expect(withPhonon({ phase: "missing" })).toBeUndefined();
    const sample = await createVoiceSamples(() => path.join(dir, "samples"))(withPhonon({ phase: "ready" })!, "zoey", new AbortController().signal);
    expect(toldOf("asked")).toMatchObject([{ voice: "zoey", text: "Hi, this is how I sound on a call." }]);
    expect(sample.byteLength - WAV_HEADER).toBe(Buffer.concat(piecesFor("Hi, this is how I sound on a call.")).byteLength);
  });

  it("speaks with its own first voice when no other voices are on the computer", async () => {
    rmSync(path.join(dir, "voices"), { recursive: true });
    const service = onComputer();
    expect((await restOf(speak(service, { voice: "zoey" }))).equals(Buffer.concat(piecesFor(TEXT)))).toBe(true);
  });

  it("speaks with the first voice it offers when only the picked voice's file is missing, and does not offer it", async () => {
    rmSync(path.join(dir, "voices", "voices", "zoey.safetensors"));
    const service = onComputer();
    for (const voice of ["zoey", "easton"]) await restOf(speak(service, { voice }));
    expect(toldOf("asked").map(({ voice }) => voice)).toEqual(["easton", "easton"]);
    expect((await service.voices("", AbortSignal.timeout(5_000), "phonon")).map(({ id }) => id)).not.toContain("zoey");
  });

  it("speaks with its own first voice, and Kokoro keeps its voices, when the list of voices is cut off", async () => {
    const list = path.join(dir, "voices", "voices.jsonl"), whole = readFileSync(list, "utf8");
    writeFileSync(list, whole.slice(0, whole.length - 10));
    const service = onComputer();
    expect((await service.voices("", AbortSignal.timeout(5_000), "kokoro")).map(({ name }) => name)).toContain("Heart");
    expect((await restOf(speak(service, { voice: "zoey" }))).equals(Buffer.concat(piecesFor(TEXT)))).toBe(true);
  });

  it("lets more sentences wait than it can speak at once, and refuses none", async () => {
    const service = onComputer(), texts = Array.from({ length: 12 }, (_, at) => `Sentence ${at}.`);
    const sounds = await Promise.all(texts.map((text) => restOf(speak(service, { text }))));
    expect(sounds.every((sound, at) => sound.equals(Buffer.concat(piecesFor(texts[at]!))))).toBe(true);
  });

  it("gives the place of a sentence that was stopped, speaking or waiting, to the next one", async () => {
    const service = onComputer({ phonon: createPhonon(files("holds-the-rest")) }), stop = new AbortController();
    const talking = Array.from({ length: 6 }, () => restOf(speak(service, {}, stop.signal)));
    await expect.poll(() => toldOf("asked").length).toBe(4);
    stop.abort();
    await Promise.all(talking);
    expect((await speak(service, { text: "Next." }).next()).done).toBe(false);
  });

  it("is ready before the first sentence once it was warmed", async () => {
    const service = onComputer();
    service.warm!("phonon");
    await expect.poll(programsAlive, { timeout: 10_000 }).toBe(1);
    await restOf(speak(service));
    expect(toldOf("started")).toHaveLength(1);
  });

  it("starts no program again while its files are being removed", async () => {
    const phonon = createPhonon(files()), service = onComputer({ phonon });
    await restOf(speak(service));
    let next: Promise<unknown> | undefined;
    await phonon.stop(async () => {
      next = refusalOf(speak(service));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(programsAlive()).toBe(0);
      rmSync(path.join(dir, "model"), { recursive: true });
    });
    expect(await next).toMatchObject({ name: "CallRefused", why: "service" });
    expect(programsAlive()).toBe(0);
  });

  it("speaks a text longer than one message whole", async () => {
    const text = Array.from({ length: 700 }, (_, at) => `Sentence number ${at} is here.`).join(" ");
    const sound = await restOf(speak(onComputer(), { text })), asked = toldOf("asked").map((one) => one.text);
    expect(asked.length).toBeGreaterThan(4);
    expect(asked.join(" ")).toBe(text);
    expect(sound.equals(Buffer.concat(asked.flatMap(piecesFor)))).toBe(true);
  });

  it("hands over the first sound while the rest is not made yet, and closes the line when stopped", async () => {
    const service = onComputer({ phonon: createPhonon(files("holds-the-rest")) }), stop = new AbortController();
    const sound = speak(service, {}, stop.signal);
    expect(Buffer.from((await sound.next()).value).equals(piecesFor(TEXT)[0]!)).toBe(true);
    const waiting = sound.next();
    stop.abort();
    expect((await waiting).done).toBe(true);
    await expect.poll(linesOpen).toBe(0);
    expect(programsAlive()).toBe(1);
  });

  it("ends a sentence at once when it is stopped while the program still starts", async () => {
    const service = onComputer({ phonon: createPhonon(files("never-ready")) }), stop = new AbortController();
    const waiting = speak(service, {}, stop.signal).next();
    await expect.poll(programsAlive, { timeout: 10_000 }).toBe(1);
    const stoppedAt = Date.now();
    stop.abort();
    expect((await waiting).done).toBe(true);
    expect(Date.now() - stoppedAt).toBeLessThan(1_000);
  });

  it("asks for nothing when it was stopped before", async () => {
    expect(await restOf(speak(onComputer(), {}, AbortSignal.abort()))).toHaveLength(0);
    expect(told()).toEqual([]);
  });

  it.each(["ends-at-start", "ends-while-speaking", "fails-while-speaking"] as const)("says that the voice failed, without the words, when the program %s", async (trouble) => {
    const refusal = await refusalOf(speak(onComputer({ phonon: createPhonon(files(trouble)) })));
    expect(refusal).toMatchObject({ name: "CallRefused", why: "service" });
    expect(String(refusal)).not.toContain("build");
  });

  it("says that the voice failed when its program is not there", async () => {
    const phonon = createPhonon({ ...files(), command: [path.join(dir, "missing")] });
    expect(await refusalOf(speak(onComputer({ phonon })))).toMatchObject({ name: "CallRefused", why: "service" });
  });

  it("starts the program again for the next sentence after it ended", async () => {
    const service = onComputer();
    await restOf(speak(service));
    process.kill(toldOf("started")[0]!.pid, "SIGKILL");
    await expect.poll(programsAlive).toBe(0);
    await expect.poll(() => restOf(speak(service)).then((sound) => sound.equals(Buffer.concat(piecesFor(TEXT))), () => false), { timeout: 10_000 }).toBe(true);
  });

  it("is reached from this computer only, and is told none of the computer's settings", async () => {
    vi.stubEnv("TAKO_MADE_UP_SETTING", "secret");
    await restOf(speak(onComputer()));
    const [{ port, env }] = toldOf("started") as [Extract<Told, { type: "started" }>];
    const others = Object.values(networkInterfaces()).flat().map((one) => one!.address).filter((address) => address !== "127.0.0.1");
    expect(await isOpenAt("127.0.0.1", port)).toBe(true);
    for (const host of ["127.0.0.2", ...others]) expect(await isOpenAt(host, port)).toBe(false);
    expect(env).not.toContain("TAKO_MADE_UP_SETTING");
  });

  it("does not use a program that others can reach, and ends it", async () => {
    const refusal = await refusalOf(speak(onComputer({ phonon: createPhonon(files("listens-everywhere")) })));
    expect(refusal).toMatchObject({ name: "CallRefused", why: "service" });
    expect(toldOf("asked")).toEqual([]);
    await expect.poll(programsAlive).toBe(0);
  });

  it("ends the program when nothing was said for a while, and when it is stopped", async () => {
    const idle = onComputer({ phonon: createPhonon(files(), { idleMs: 50 }) });
    await restOf(speak(idle));
    await expect.poll(programsAlive).toBe(0);
    const leaves = speak(idle);
    await leaves.next();
    await leaves.return!();
    await expect.poll(programsAlive).toBe(0);
    const phonon = createPhonon(files());
    await restOf(speak(onComputer({ phonon })));
    expect(programsAlive()).toBe(1);
    await phonon.stop();
    expect(programsAlive()).toBe(0);
  });

  it.each(["quits", "is ended by force"])("leaves nothing running when Tako %s in the middle of a sentence", async (how) => {
    const script = path.join(dir, "tako.mjs");
    writeFileSync(script, `const { createPhonon } = await import(${JSON.stringify(pathToFileURL(path.join(import.meta.dirname, "phonon.ts")).href)});
      for await (const _ of createPhonon(${JSON.stringify(files("holds-the-rest"))}).speak(${JSON.stringify(sentence())}, new AbortController().signal)) { ${how === "quits" ? "process.exit(0)" : 'process.kill(process.pid, "SIGKILL")'}; }`);
    await once(spawn(process.execPath, [script], { stdio: "inherit" }), "exit");
    expect(toldOf("asked")).toHaveLength(1);
    await expect.poll(programsAlive).toBe(0);
  });
});

describe("Kokoro", { timeout: 30_000 }, () => {
  it("speaks part after part, each handed over as soon as it is made", async () => {
    const kokoro = kokoroThat(`if (!request.text.includes("second")) ${SPEAKS}`);
    const sound = speak(onComputer({ kokoro }), { model: "kokoro", text: `${"The first part is this one. ".repeat(7)}The second part comes later.` });
    expect(Buffer.from((await sound.next()).value).equals(KOKORO_SOUND)).toBe(true);
    await sound.return!();
  });

  it("asks for a sentence full of figures in parts that the model can say whole", async () => {
    const text = "Sales were $1,284,377 in January, $1,377,461 in February, $1,466,239 in March, $1,583,914 in April, $1,694,528 in May, $1,788,346 in June and $1,977,773 in July.";
    await restOf(speak(onComputer(), { model: "kokoro", text }));
    const parts = kokoroHeard().map((one) => one.text as string);
    expect(parts.join(" ")).toBe(text);
    expect(Math.max(...parts.map((part) => part.match(/\d/g)!.length))).toBeLessThan(30);
  });

  it("speaks the next answer without finishing the one that was talked over", async () => {
    const service = onComputer({ kokoro: kokoroThat(`if (request.text === "The old answer.") for (;;) {} ${SPEAKS}`) }), stop = new AbortController();
    const old = speak(service, { model: "kokoro", text: "The old answer." }, stop.signal).next();
    await expect.poll(() => existsSync(path.join(dir, "kokoro.jsonl"))).toBe(true);
    stop.abort();
    expect((await old).done).toBe(true);
    expect((await restOf(speak(service, { model: "kokoro" }))).equals(KOKORO_SOUND)).toBe(true);
  });

  it("goes on with one listener's sentence when another one stops theirs", async () => {
    const service = onComputer({ kokoro: kokoroThat(`setTimeout(() => { ${SPEAKS} }, 300);`) }), stop = new AbortController();
    const stopped = restOf(speak(service, { model: "kokoro" }, stop.signal)), other = restOf(speak(service, { model: "kokoro" }));
    await expect.poll(() => existsSync(path.join(dir, "kokoro.jsonl")) && kokoroHeard().length).toBe(2);
    stop.abort();
    expect(await stopped).toHaveLength(0);
    expect((await other).equals(KOKORO_SOUND)).toBe(true);
    expect(kokoroHeard()).toHaveLength(2);
  });

  it("uses the picked voice and speed, within what it takes", async () => {
    const service = onComputer();
    await restOf(speak(service, { model: "kokoro", voice: "bm_george", speed: 1.2 }));
    await restOf(speak(service, { model: "kokoro", voice: "zoey", speed: 3 }));
    expect(kokoroHeard()).toMatchObject([{ text: TEXT, voice: "bm_george", speed: 1.2 }, { text: TEXT, voice: "af_heart", speed: 1.4 }]);
  });

  it("ends at once when it is stopped while a part is being made", async () => {
    const stop = new AbortController(), waiting = speak(onComputer({ kokoro: kokoroThat("") }), { model: "kokoro" }, stop.signal).next();
    setTimeout(() => stop.abort(), 200);
    expect((await waiting).done).toBe(true);
  });

  it("says that the voice failed, without the words, when it can't speak", async () => {
    const kokoro = kokoroThat(`process.send({ id: request.id, ok: false, error: "no file for " + request.text });`);
    const refusal = await refusalOf(speak(onComputer({ kokoro }), { model: "kokoro" }));
    expect(refusal).toMatchObject({ name: "CallRefused", why: "service" });
    expect(String(refusal)).not.toContain("build");
  });
});
