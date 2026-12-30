import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { OwnVoiceWork } from "../../../../packages/shared/own-voices.ts";
import type { VoicesInUse, WireBot, WireMessage } from "../../../../packages/shared/wire.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../../testing/linked-servers.ts";
import { openSse } from "../../testing/sse.ts";

const POLL = { timeout: 30_000, interval: 250 };

describe("a bot on another computer that is asked to copy a voice", { timeout: 90_000 }, () => {
  let linked: LinkedServers, here: LinkedServer, there: LinkedServer, scratch: string, tools: string;
  const ask = async <Answer>(server: LinkedServer, method: string, place: string, body?: unknown, headers: object = { origin: server.url }): Promise<{ status: number; body: Answer }> => {
    const answer = await fetch(`${server.url}/api/${place}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: answer.status, body: await answer.json() as Answer };
  };

  async function signedIn(server: LinkedServer): Promise<object> {
    const { body: { code } } = await ask<{ code: string }>(server, "POST", "auth/pairing", { label: "Browser" });
    const { body: { token } } = await ask<{ token: string }>(server, "POST", "auth/pair", { code, label: "Browser" });
    return { authorization: `Bearer ${token}` };
  }

  beforeAll(async () => {
    scratch = mkdtempSync(path.join(tmpdir(), "tako-voice-there-"));
    tools = path.join(scratch, "tools.json");
    writeFileSync(tools, JSON.stringify([{ tool: "tako_action", arguments: { action: "voice.own-copy", input: { name: "Ada" } } }]));
    linked = await launchLinkedServers(["desktop-d", "server-a"], { env: { TAKO_NO_TEST_BOTS: "1", FAKE_CLAUDE_MCP_TOOLS_FILE: tools } });
    [here, there] = linked.servers as [LinkedServer, LinkedServer];
  }, 60_000);
  afterAll(async () => {
    await linked?.close();
    await removeTempDir(scratch);
  });

  it("puts the card in the chat here, and only the person's press here goes on with it there", async () => {
    const { bot } = (await ask<{ bot: WireBot }>(there, "POST", "bots", { name: "Rio" })).body, events = await openSse(`${here.url}/api/events`);
    await expect.poll(async () => (await ask<{ bots: WireBot[] }>(here, "GET", "bots?messages=0")).body.bots.some(({ id }) => id === bot.id), POLL).toBe(true);
    expect((await ask(here, "POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Copy my voice." })).status).toBe(202);
    const card = async () => (await ask<{ messages: WireMessage[] }>(here, "GET", `threads/${bot.threadId}/messages?limit=50`)).body.messages.flatMap(({ ownVoice }) => ownVoice ?? [])[0];
    await expect.poll(card, POLL).toMatchObject({ show: "work" });
    rmSync(tools);
    const shown = await card(), id = shown?.show === "work" ? shown.work : "", place = `voice/own/works/${id}`, onDevice = `onDevice=${there.id}`;
    expect((await ask(here, "GET", place)).status, "the page's own computer has no such recording").toBe(404);
    expect((await ask<OwnVoiceWork>(here, "GET", `${place}?${onDevice}`)).body).toMatchObject({ id, name: "Ada", state: { phase: "waiting-for-recording" } });

    const yes = { name: "Ada", model: "pokka-mini", speakerAgreed: true, keepRecording: true };
    expect((await ask(here, "POST", `${place}/make?${onDevice}`, yes, {})).status, "no person pressed").toBe(403);
    expect((await ask(here, "POST", `${place}/make?${onDevice}`, yes, await signedIn(here))).status, "the press counts, and there is no recording yet").toBe(409);

    const before = events.frames.length;
    await ask(here, "DELETE", `${place}?${onDevice}`);
    const isToldToAskAgain = () => events.frames.slice(before).some(({ kind, relayedFrom }) => relayedFrom === there.id && ["own-voices", "lists.stale"].includes(kind));
    await expect.poll(isToldToAskAgain, POLL).toBe(true);
    await expect.poll(card, POLL).toMatchObject({ ended: { as: "cancelled", name: "Ada" } });
    events.close();
  });

  it("refuses to play a voice whose computer is off, and says so when it was deleted", async () => {
    const { bot } = (await ask<{ bot: WireBot }>(there, "POST", "bots", { name: "Moss" })).body, play = (voice: string) => ask(there, "POST", `threads/${bot.threadId}/voice-sample`, { voice });
    const itsVoice = async (own: string) => {
      await ask(there, "PATCH", `bots/${bot.id}`, { voices: { own } });
      return (await ask<{ inUse: VoicesInUse }>(there, "GET", "voice/presets/in-use/voices")).body.inUse.own?.fromElsewhere;
    };
    await ask(there, "PUT", "voice/presets/in-use", { id: "computer" });
    expect(await play("own-deleted")).toMatchObject({ status: 409, body: { code: "own-voice-gone" } });
    expect(await itsVoice("own-deleted")).toEqual([{ id: "own-deleted", missing: "own-voice-gone" }]);
    await here.stop();
    await expect.poll(async () => (await play("own-ada")).body, POLL).toMatchObject({ code: "own-voice-away" });
    expect(await itsVoice("own-ada")).toEqual([{ id: "own-ada", missing: "own-voice-away" }]);
    const events = await openSse(`${there.url}/api/events`);
    await here.start();
    await events.until((frame) => frame.kind === "own-voices" && frame.relayedFrom === undefined, 60_000);
    expect(await itsVoice("own-ada"), "its computer is back and says it has no such voice").toEqual([{ id: "own-ada", missing: "own-voice-gone" }]);
    events.close();
  });
});
