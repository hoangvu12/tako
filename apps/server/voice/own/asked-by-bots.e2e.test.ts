import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { OwnVoiceCard, OwnVoicesAndWorks, OwnVoiceWork } from "../../../../packages/shared/own-voices.ts";
import type { WireBot, WireMessage } from "../../../../packages/shared/wire.ts";
import { runControlTako } from "../../../../scripts/control-tako.ts";
import { encodeWav } from "../../local-voice/wav.ts";
import { launchRestartableServer, type RestartableServer } from "../../testing/restartable-server.ts";
import { SPOKEN_RATE } from "../speaking/contract.ts";
import type { SavedVoice } from "./voices.ts";
import type { SavedWork } from "./works.ts";

const SOUND = Buffer.from(encodeWav(Float32Array.from({ length: 8 * SPOKEN_RATE }, (_, at) => Math.sin(at / 20) / 2), SPOKEN_RATE));
const RECORDING = { name: "voice note.m4a", seconds: 8, bars: [0.5], read: false, noisy: false }, PART = { from: 0, to: 6 };
const ADA: SavedVoice = { id: "own-ada", name: "Ada", madeWith: "pokka-mini", madeAt: 2, agreedAt: 1, language: "en", part: PART, otherParts: [], words: null, recording: RECORDING };

describe("a voice that a bot is asked to copy", { timeout: 90_000 }, () => {
  let server: RestartableServer, bot: WireBot;
  const ask = async <Answer>(method: string, place: string, body?: unknown): Promise<{ status: number; body: Answer }> => {
    const answer = await fetch(`${server.url}/api/${place}`, { method, headers: { "content-type": "application/json", origin: server.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: answer.status, body: await answer.json() as Answer };
  };
  const tools = () => path.join(server.dataDir, "tools.json");
  const botCalls = (action: string, input: object) => writeFileSync(tools(), JSON.stringify([{ tool: "tako_action", arguments: { action, input } }]));
  const cards = async () => (await ask<{ messages: WireMessage[] }>("GET", `threads/${bot.threadId}/messages?limit=100`)).body.messages.flatMap(({ id, ownVoice }) => ownVoice ? [{ id, card: ownVoice }] : []);
  const workOf = (card: OwnVoiceCard): string => card.show === "work" ? card.work : "";
  const voicePicked = async () => (await ask<{ bots: WireBot[] }>("GET", "bots")).body.bots.find(({ id }) => id === bot.id)!.voices?.own;

  beforeAll(async () => {
    const env: NodeJS.ProcessEnv = { TAKO_NO_TEST_BOTS: "1", TAKO_FOUR_VOICES: "1" };
    server = await launchRestartableServer({ env });
    env.FAKE_CLAUDE_MCP_TOOLS_FILE = tools();
    await server.stop();
    await server.start();
    bot = (await ask<{ bot: WireBot }>("POST", "bots", { name: "Nova" })).body.bot;
  }, 60_000);
  afterAll(async () => { await server?.close(); });

  it("waits on a card for the person's recording, over a restart too, until they cancel", async () => {
    botCalls("voice.own-copy", { name: "Ada" });
    await runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "copy my voice", "--url", server.url]);
    await runControlTako(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", server.url]);
    rmSync(tools());
    const asked = await cards(), id = workOf(asked[0]!.card);
    expect(asked).toHaveLength(1);
    const { body: work } = await ask<OwnVoiceWork>("GET", `voice/own/works/${id}`);
    expect(work).toMatchObject({ name: "Ada", model: "pokka-mini", askedBy: { botId: bot.id, threadId: bot.threadId }, forBot: { botId: bot.id, name: "Nova" }, state: { phase: "waiting-for-recording", language: "en" } });
    expect(work.models.find(({ id: model }) => model === "neutts")!.dictation, "its words are the sentence").toEqual({ state: "not-needed" });
    const hearing = async () => (await ask<OwnVoiceWork>("GET", `voice/own/works/${id}`)).body.models.map(({ missing }) => missing.parts.some(({ what }) => what === "hearing-on-calls"));
    expect(await hearing(), "calls aren't set up, so what they hear with comes along").toEqual(work.models.map(() => true));
    await ask("PUT", "voice/presets/in-use", { id: "computer" });
    expect(await hearing(), "calls are set up already").toEqual(work.models.map(() => false));
    await ask("PUT", "voice/presets/in-use", { id: null });
    await server.stop();
    await server.start();
    expect((await ask<OwnVoiceWork>("GET", `voice/own/works/${id}`)).body.state).toEqual(work.state);
    await ask("DELETE", `voice/own/works/${id}`);
    expect((await cards()).map((one) => one.card)).toEqual([{ show: "work", work: id, ended: { as: "cancelled", name: "Ada" } }]);
  });

  it("is told to the bot once it is made, even when Tako stopped in between, and the bot shows it", async () => {
    await server.stop();
    const work: SavedWork = {
      id: "work-made", name: "Ada", model: "pokka-mini", at: "ready", recording: RECORDING, sentence: null, language: "en", parts: [PART], part: PART, isPartPicked: false, words: null, agreedAt: 1, callsFollow: false, keepRecording: true,
      dictation: null, voiceId: ADA.id, askedBy: { botId: bot.id, threadId: bot.threadId }, forBot: { botId: bot.id, name: bot.name }, newsOwedSince: 1,
    };
    const failed: SavedWork = { ...work, id: "work-failed", name: "Omar", at: "failed", failed: "model", voiceId: null, agreedAt: 3 };
    for (const [folder, file, saved, sound] of [["voices/own-ada", "voice.json", ADA, "recording.wav"], ["works/work-made", "work.json", work, "plain.wav"], ["works/work-failed", "work.json", failed, "plain.wav"]] as const) {
      const inside = path.join(server.dataDir, "own-voices", folder);
      mkdirSync(inside, { recursive: true });
      writeFileSync(path.join(inside, file), JSON.stringify(saved));
      writeFileSync(path.join(inside, sound), SOUND);
    }
    botCalls("voice.own-show", { id: ADA.id });
    await server.start();
    const result = { show: "result", voice: ADA.id, name: "Ada", forBot: { botId: bot.id, name: "Nova" } };
    await expect.poll(async () => (await cards()).slice(1).map(({ card }) => card), { timeout: 60_000, message: "one turn for each of the two results" }).toEqual([result, result]);
    rmSync(tools());
    const owedSince = (id: string) => (JSON.parse(readFileSync(path.join(server.dataDir, "own-voices", "works", id, "work.json"), "utf8")) as SavedWork).newsOwedSince;
    await expect.poll(() => [owedSince(work.id), owedSince(failed.id)]).toEqual([null, null]);
    await ask("DELETE", `voice/own/works/${failed.id}`);
    expect((await ask<OwnVoiceWork>("GET", `voice/own/${ADA.id}/work`)).body).toMatchObject({ id: work.id, state: { phase: "ready", voice: { id: ADA.id } } });
  });

  it("is used and taken back from its card, and recorded again on a new one", async () => {
    const { id } = (await cards()).at(-1)!, press = (what: string, body?: object) => ask<{ card: OwnVoiceCard; work: OwnVoiceWork; code: string }>("POST", `threads/${bot.threadId}/own-voice/${id}/${what}`, body);
    for (const _ of ["once", "twice"]) expect((await press("use", {})).body.card).toMatchObject({ used: {} });
    expect(await voicePicked()).toBe(ADA.id);
    expect((await press("use", { undo: true })).body.card).toMatchObject({ used: { undone: true } });
    expect(await voicePicked()).toBeUndefined();
    const { status, body: { code } } = await press("use", { undo: true });
    expect([status, code]).toEqual([409, "changed-since"]);
    const { body: { work } } = await press("record-again");
    expect(work).toMatchObject({ name: "Ada", state: { phase: "waiting-for-recording" } });
    expect(workOf((await cards()).at(-1)!.card)).toBe(work.id);
    await ask("DELETE", `voice/own/works/${work.id}`);
    expect((await ask<OwnVoicesAndWorks>("GET", "voice/own")).body.voices.map(({ name }) => name)).toEqual(["Ada"]);
  });
});
