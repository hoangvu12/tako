import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { botReactor } from "../../packages/shared/reactions.ts";
import { failedTurnCause } from "../../packages/shared/failed-turn.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { openSse } from "./testing/sse.ts";

async function chat(env: Record<string, string>) {
  const scratch = mkdtempSync(join(tmpdir(), "tako-reply-delivery-"));
  const fixture = await launchVerificationServer({
    FAKE_CLAUDE_REPLY_STATE: join(scratch, "reply-state"),
    FAKE_CLAUDE_TOOL_CALLS: "[]",
    FAKE_CLAUDE_STREAM_CADENCE: "2:5",
    ...env,
  });
  const api = async (method: string, path: string, body?: unknown, expected = 200) => {
    const response = await fetch(fixture.info.url + path, {
      method,
      headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(result)}`).toBe(expected);
    return result;
  };
  const stream = await openSse(`${fixture.info.url}/api/events`, { origin: fixture.info.url });
  const { bot } = await api("POST", "/api/bots", { name: "Scout" }, 201);
  const threadId = bot.threadId as string;
  const transcript = async (): Promise<any[]> => (await api("GET", `/api/threads/${threadId}/messages`)).messages;
  const botRow = async () => (await api("GET", "/api/bots?messages=0")).bots.find((candidate: any) => candidate.id === bot.id);
  const said = async () => { const rows = await transcript(); return rows.slice(rows.findIndex((m) => m.role === "user") + 1 || rows.length).filter((m) => m.role === "bot" && m.kind === "text").map((m) => m.text); };
  const turnsRun = () => Number(readFileSync(join(scratch, "reply-state"), "utf8"));
  const deliveryLog = () => readFileSync(fixture.info.logPath, "utf8").split("\n").filter((line) => line.includes("reply delivery:"));
  const ask = async (text: string) => {
    const before = stream.frames.length;
    await api("POST", `/api/bots/${bot.id}/messages`, { threadId, text }, 202);
    await stream.until((frame) => stream.frames.indexOf(frame) >= before && frame.kind === "runtime" && frame.event?.type === "turn.completed" && frame.event.threadId === threadId, 20_000);
    await expect.poll(async () => Boolean((await botRow()).busy), { timeout: 20_000 }).toBe(false);
  };
  return {
    bot, threadId, api, stream, transcript, botRow, said, turnsRun, deliveryLog, ask,
    close: async () => { stream.close(); await fixture.close(); await removeTempDir(scratch); },
  };
}

it("shows each send_message call as its own message, and resumes once a turn whose answer stayed in its own text", async () => {
  const c = await chat({
    FAKE_CLAUDE_PLAIN_TEXT: "Last week's was 3.9 GB.",
    FAKE_CLAUDE_REPLIES: JSON.stringify([["Checking the backup.", "It's 4.2 GB."], "Last week's was 3.9 GB.", "Last week's backup was 3.9 GB."]),
  });
  try {
    await c.ask("How big is the backup?");
    expect(await c.said()).toEqual(["Checking the backup.", "It's 4.2 GB."]);
    expect(c.deliveryLog()).toEqual([]);

    await c.ask("And last week's?");
    await expect.poll(c.said, { timeout: 20_000 }).toEqual(["Checking the backup.", "It's 4.2 GB.", "Last week's backup was 3.9 GB."]);
    await expect.poll(c.deliveryLog, { timeout: 20_000 }).toEqual([
      expect.stringContaining("reply delivery: claudeAgent ended with its reply private; resuming once"),
      expect.stringContaining("reply delivery: claudeAgent recovered after the resume"),
    ]);
    expect((await c.transcript()).filter((m) => m.role === "user").map((m) => m.text)).toEqual(["How big is the backup?", "And last week's?"]);
    expect(c.turnsRun()).toBe(3);
  } finally {
    await c.close();
  }
}, 90_000);

it("shows nothing of a bot that never sends, resumes it only once, and leaves the chat read", async () => {
  const c = await chat({ FAKE_CLAUDE_PLAIN_TEXT: "1", FAKE_CLAUDE_REPLIES: JSON.stringify(["The backup is 4.2 GB.", "It is 4.2 GB.", "Still 4.2 GB."]) });
  try {
    await c.api("PATCH", `/api/bots/${c.bot.id}`, { unread: false });
    const before = c.stream.frames.length;
    await c.ask("How big is the backup?");
    await expect.poll(c.deliveryLog, { timeout: 20_000 }).toEqual([
      expect.stringContaining("reply delivery: claudeAgent ended with its reply private; resuming once"),
      expect.stringContaining("reply delivery: claudeAgent sent nothing after the resume"),
    ]);
    await expect.poll(async () => Boolean((await c.botRow()).busy), { timeout: 20_000 }).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(c.turnsRun()).toBe(2);
    expect(await c.said()).toEqual([]);
    expect((await c.transcript()).filter((m) => m.tool && failedTurnCause(m.tool.name) !== null)).toEqual([]);
    const shownText = c.stream.frames.slice(before).filter((frame) => frame.kind === "runtime" && frame.event?.threadId === c.threadId &&
      ((frame.event.type === "content.delta" && frame.event.streamKind === "assistant_text") || (frame.event.type === "item.completed" && frame.event.itemType === "assistant_text")));
    expect(shownText).toEqual([]);
    expect((await c.botRow()).unread).toBe(false);
  } finally {
    await c.close();
  }
}, 90_000);

it("notifies once when the resumed bot sends the answer the chat already shows, and leaves a read chat read", async () => {
  const c = await chat({
    FAKE_CLAUDE_MCP_TOOLS: JSON.stringify([{ tool: "send_message", arguments: { text: "The backup is 4.2 GB." } }]),
    FAKE_CLAUDE_PLAIN_TEXT: "1", FAKE_CLAUDE_REPLIES: JSON.stringify(["The answer is in the chat.", "Nothing more to send."]),
  });
  const notified = () => c.stream.frames.filter((frame) => frame.kind === "notify").map((frame) => frame.notification.body);
  try {
    await c.api("POST", `/api/bots/${c.bot.id}/messages`, { threadId: c.threadId, text: "How big is the backup?" }, 202);
    await expect.poll(notified, { timeout: 20_000 }).toEqual(["The backup is 4.2 GB."]);
    await c.api("PATCH", `/api/bots/${c.bot.id}`, { unread: false });
    await expect.poll(c.deliveryLog, { timeout: 20_000 }).toHaveLength(2);
    await expect.poll(async () => Boolean((await c.botRow()).busy), { timeout: 20_000 }).toBe(false);
    expect(c.turnsRun()).toBe(2);
    expect(await c.said()).toEqual(["The backup is 4.2 GB."]);
    expect(notified()).toEqual(["The backup is 4.2 GB."]);
    expect((await c.botRow()).unread).toBe(false);
  } finally {
    await c.close();
  }
}, 90_000);

it("ends a turn on a send without text: no bubble, no resume, no failure and no unread mark", async () => {
  const c = await chat({
    FAKE_CLAUDE_MCP_TOOLS: JSON.stringify([{ tool: "send_message", arguments: { end_turn: true } }]),
    FAKE_CLAUDE_PLAIN_TEXT: "1", FAKE_CLAUDE_REPLIES: JSON.stringify(["One report is in, the other is still out."]),
  });
  try {
    await c.api("PATCH", `/api/bots/${c.bot.id}`, { unread: false });
    await c.ask("thanks!");
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(c.turnsRun()).toBe(1);
    expect(c.deliveryLog()).toEqual([]);
    expect((await c.transcript()).filter((m) => m.role === "bot" && m.tool && failedTurnCause(m.tool.name) !== null)).toEqual([]);
    expect(await c.said()).toEqual([]);
    expect((await c.botRow()).unread).toBe(false);
  } finally {
    await c.close();
  }
}, 90_000);

it("lets a reaction to a thanks be the whole reply: on their message, with no bubble, resume, notification or unread mark", async () => {
  const c = await chat({
    FAKE_CLAUDE_MCP_TOOLS: JSON.stringify([{ tool: "react", arguments: { emoji: "❤️", end_turn: true } }]),
    FAKE_CLAUDE_PLAIN_TEXT: "1", FAKE_CLAUDE_REPLIES: JSON.stringify(["They said thanks, so a heart is enough."]),
  });
  try {
    await c.api("PATCH", `/api/bots/${c.bot.id}`, { unread: false });
    const before = c.stream.frames.length;
    await c.ask("thanks!");
    const rows = await c.transcript();
    expect(rows.find((m) => m.role === "user" && m.text === "thanks!")?.reactions).toEqual([{ emoji: "❤️", by: botReactor(c.bot.id), name: "Scout", at: expect.any(Number) }]);
    expect(await c.said()).toEqual([]);
    expect(rows.filter((m) => m.tool && failedTurnCause(m.tool.name) !== null)).toEqual([]);
    expect((await c.botRow()).unread).toBe(false);
    expect(c.stream.frames.slice(before).filter((frame) => frame.kind === "notify" && frame.notification?.kind === "done" && frame.notification.threadId === c.threadId)).toEqual([]);
    expect(c.deliveryLog()).toEqual([]);
  } finally {
    await c.close();
  }
}, 90_000);
