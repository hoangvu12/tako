// The fake Claude CLI in `slow` mode holds every reply until the gate file exists, so "still working" is a state the test controls.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlDusk } from "../../scripts/control-dusk.ts";
import type { WireGroup } from "../../packages/shared/wire.ts";

type Message = { role: string; kind: string; text?: string; tool?: { name?: string; ok?: boolean }; from?: { botId: string } };

describe.skipIf(process.platform === "win32")("parallel room threads", () => {
  it("runs threads side by side, stops one thread alone, and queues a shared bot thread by thread", async () => {
    const gateDir = mkdtempSync(join(tmpdir(), "dusk-parallel-threads-"));
    const gate = join(gateDir, "finish.gate");
    const fixture = await launchVerificationServer({
      ...process.env,
      FAKE_CLAUDE_MODE: "slow",
      FAKE_CLAUDE_SLOW_FINISH_GATE: gate,
    });
    const { url } = fixture.info;
    const control = (...args: string[]) => runControlDusk([...args, "--url", url]) as Promise<any>;
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(url + path, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = await response.json() as any;
      expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
      return result;
    };
    const fleet = async () => await api("GET", "/api/bots?messages=0") as { bots: Array<{ id: string; busy?: boolean }>; groups: WireGroup[] };
    const room = async (id: string) => (await fleet()).groups.find((group) => group.id === id)!;
    const task = async (roomId: string, threadId: string) => (await room(roomId)).tasks?.find((item) => item.threadId === threadId);
    const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=50`)).messages as Message[];
    const replied = async (threadId: string, botId: string) =>
      (await messages(threadId)).some((message) => message.role === "bot" && message.kind === "text" && message.from?.botId === botId);
    const newThread = async (roomId: string, title: string) => (await api("POST", `/api/groups/${roomId}/tasks`, { title })).group.threadId as string;
    const send = (roomId: string, threadId: string, text: string) => api("POST", `/api/groups/${roomId}/messages`, { text, threadId });
    const POLL = { timeout: 30_000, interval: 100 };

    try {
      const xena = (await control("new-bot", "--name", "Xena")).bot;
      const yuri = (await control("new-bot", "--name", "Yuri")).bot;

      const solo = (await control("new-channel", "--name", "Solo room", "--members", xena.id)).channel;
      xena.id = (await room(solo.id)).memberIds[0];
      const soloFirst = solo.activeTaskId as string;
      const soloSecond = await newThread(solo.id, "Second");
      const soloThird = await newThread(solo.id, "Third");
      await send(solo.id, soloFirst, "First thread work");
      await expect.poll(async () => (await task(solo.id, soloFirst))?.busyBotId, POLL).toBe(xena.id);
      await send(solo.id, soloSecond, "Second thread work");
      await send(solo.id, soloThird, "Third thread work");
      for (const threadId of [soloSecond, soloThird]) {
        await expect.poll(async () => (await messages(threadId)).some((message) =>
          message.kind === "activity" && message.tool?.name?.includes("is finishing another conversation")), POLL).toBe(true);
        expect((await task(solo.id, threadId))?.working).toBe(true);
      }
      expect((await room(solo.id)).tasks?.filter((item) => item.busyBotId === xena.id).map((item) => item.threadId)).toEqual([soloFirst]);

      writeFileSync(gate, "finish");
      for (const threadId of [soloFirst, soloSecond, soloThird]) {
        // on failure, name what the thread holds instead (a skip, a stale chip)
        await expect.poll(() => replied(threadId, xena.id), POLL).toBe(true).catch(async (error) => {
          throw new Error(`${threadId}: ${JSON.stringify((await messages(threadId)).map((m) => [m.role, m.kind, m.text?.slice(0, 80), m.tool?.name]))}\n${error}`);
        });
      }
      await expect.poll(async () => (await room(solo.id)).tasks?.some((item) => item.working || item.busyBotId), POLL).toBe(false);
      for (const threadId of [soloSecond, soloThird]) {
        const transcript = await messages(threadId);
        expect(transcript.filter((message) => message.kind === "activity" && /skipped/.test(message.tool?.name ?? ""))).toEqual([]);
        expect(transcript.find((message) => message.tool?.name?.includes("is finishing another conversation"))?.tool?.ok).toBe(true);
      }

      rmSync(gate);
      const zane = (await control("new-bot", "--name", "Zane")).bot;
      const pair = (await control("new-channel", "--name", "Pair room", "--members", `${xena.id},${yuri.id}`)).channel;
      yuri.id = (await room(pair.id)).memberIds[1];
      const side = (await control("new-channel", "--name", "Side room", "--members", zane.id)).channel;
      zane.id = (await room(side.id)).memberIds[0];
      const sideThread = side.activeTaskId as string;
      const pairFirst = pair.activeTaskId as string;
      const pairSecond = await newThread(pair.id, "Second pair thread");
      const busy = async (ids: string[]) => {
        const bots = (await fleet()).bots;
        return ids.map((id) => bots.find((bot) => bot.id === id)?.busy === true);
      };
      const waitingIn = async (threadId: string) => (await messages(threadId))
        .filter((message) => message.kind === "activity" && message.tool?.name?.includes("is finishing another conversation"))
        .map((message) => message.from?.botId).sort();

      await send(pair.id, pairFirst, "Take the first thread");
      await send(side.id, sideThread, "Take the side room");
      for (const [threadId, botId] of [[pairFirst, xena.id], [pairFirst, yuri.id], [sideThread, zane.id]] as const) {
        await expect.poll(() => replied(threadId, botId), POLL).toBe(true);
      }
      expect(await busy([xena.id, yuri.id, zane.id])).toEqual([true, true, true]);
      await send(pair.id, pairSecond, "Take the second thread");
      await expect.poll(() => waitingIn(pairSecond), POLL).toEqual([xena.id, yuri.id].sort());

      await api("POST", `/api/groups/${pair.id}/interrupt`, { threadId: pairFirst });
      await expect.poll(async () => (await task(pair.id, pairFirst))?.working, POLL).toBe(false);
      expect(await task(pair.id, pairSecond)).toMatchObject({ working: true });

      writeFileSync(gate, "finish");
      for (const botId of [xena.id, yuri.id]) await expect.poll(() => replied(pairSecond, botId), POLL).toBe(true);
      await expect.poll(async () => (await task(pair.id, pairSecond))?.working, POLL).toBe(false);
      expect(existsSync(gate)).toBe(true);
    } finally {
      if (!existsSync(gate)) writeFileSync(gate, "finish");
      await fixture.close();
      rmSync(gateDir, { recursive: true, force: true });
    }
  }, 120_000);
});
