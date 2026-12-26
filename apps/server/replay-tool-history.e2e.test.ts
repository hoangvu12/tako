import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { request } from "../../scripts/mcp-server.ts";
import type { WireMessage } from "../../packages/shared/wire.ts";
import { withoutTurnClock } from "./testing/turn-clock-text.ts";

it("names earlier tool calls in a rebuilt session only when switched on", async () => {
  const fixture = await launchVerificationServer({
    // The launcher keeps only OS launch variables and FAKE_CLAUDE_* knobs.
    ...process.env,
    FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([
      { name: "Bash", input: { command: "pnpm test", description: "INPUT_PREVIEW_ONLY" }, output: "RESULT_BODY 3 failed", ok: false },
      { name: "Read", input: { file_path: "/fixture/notes.md", limit: 40 }, output: "RESULT_BODY notes", ok: true },
    ]),
  }, undefined, undefined, undefined, undefined, ["codex"]);
  const evidence: unknown[] = [{ fixture: fixture.info }];
  const control = async (...args: string[]) => {
    const result = await runControlTako([...args, "--url", fixture.info.url]) as any;
    evidence.push({ command: args, result });
    return result;
  };
  try {
    const bot = (await control("new-bot", "--name", "Replay probe")).bot;
    const thread: string = bot.activeTaskId;
    const messages = async () =>
      (await request(`/api/threads/${thread}/messages?limit=100`, {}, fixture.info.url) as { messages: WireMessage[] }).messages;
    const settled = async () =>
      expect((await control("wait", "--bot", bot.id, "--task", thread, "--timeout", "30")).status).toBe("settled");
    const prompt = () => {
      const text = withoutTurnClock(String(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).prompt.message.content));
      evidence.push({ prompt: text });
      return text;
    };
    const send = async (text: string) => {
      await control("send", "--bot", bot.id, "--task", thread, "--text", text);
      await settled();
      return prompt();
    };
    const rewind = async (text: string) => {
      const latest = (await messages()).findLast(message => message.role === "user")!;
      await control("edit", "--bot", bot.id, "--task", thread, "--message", latest.id, "--text", text);
      await settled();
      return prompt();
    };
    const toolLines = (text: string) => text.split("\n").filter(line => line.startsWith("Assistant: [ran: "));

    await send("FIRST_REQUEST run the tests");
    const calls = (await messages()).filter(message => message.tool?.itemId);
    expect(calls.map(message => [message.tool?.name, message.tool?.ok])).toEqual([["Bash", false], ["Read", true]]);
    expect(calls[1]!.tool).toMatchObject({ name: "Read", input: expect.stringContaining('"file_path": "/fixture/notes.md"') });
    expect(calls[1]!.tool?.summary).toBeUndefined();

    expect(await send("SECOND_REQUEST anything else?")).toBe("SECOND_REQUEST anything else?");

    const off = await rewind("SECOND_REQUEST, edited");
    expect(off).toContain("rewound this conversation");
    expect(off).toContain("User: FIRST_REQUEST run the tests");
    expect(off).not.toContain("[ran: ");

    await request("/api/config", { method: "PATCH", body: JSON.stringify({ context: { replayToolHistory: true } }) }, fixture.info.url);

    const on = await rewind("SECOND_REQUEST, edited again");
    expect(toolLines(on)).toEqual(["Assistant: [ran: Bash: pnpm test (failed)]", "Assistant: [ran: Read: /fixture/notes.md (ok)]"]);
    expect(on).toMatch(/User: FIRST_REQUEST run the tests\nAssistant: \[ran: Bash: pnpm test \(failed\)\]\nAssistant: \[ran: Read: \/fixture\/notes\.md \(ok\)\]\nAssistant: (?!\[)/);
    expect(on).not.toContain("RESULT_BODY");
    expect(on).not.toContain("INPUT_PREVIEW_ONLY");
    expect(on.split("\n").filter(line => !line.startsWith("Assistant: [ran: ")).join("\n"))
      .toBe(off.replace("SECOND_REQUEST, edited", "SECOND_REQUEST, edited again"));

    expect(await send("THIRD_REQUEST thanks")).toBe("THIRD_REQUEST thanks");

    const codex = (await control("models")).instances.find((item: any) => item.instanceId === "codex");
    await request(`/api/bots/${bot.id}/tasks/${thread}`, { method: "PATCH", body: JSON.stringify({
      modelSelection: { instanceId: "codex", model: codex.models.options[0].id }, requireAvailableModel: true,
    }) }, fixture.info.url);
    await control("send", "--bot", bot.id, "--task", thread, "--text", "FOURTH_REQUEST carry on");
    await settled();
    const sent = readFileSync(join(fixture.info.dataDir, "native", `${thread}.ndjson`), "utf8").trim().split("\n")
      .map(line => JSON.parse(line)).findLast(entry => entry.dir === "out" && entry.msg?.method === "turn/start");
    const joined = withoutTurnClock((sent.msg.params.input as Array<{ text?: string }>).map(part => part.text ?? "").join("\n"));
    evidence.push({ codex: joined });
    expect(joined).toContain("joining this conversation mid-thread");
    expect(toolLines(joined)).toEqual([...toolLines(on), ...toolLines(on), ...toolLines(on)]);
    expect(joined).not.toContain("RESULT_BODY");
    expect(joined.endsWith("FOURTH_REQUEST carry on")).toBe(true);

    expect(JSON.stringify(await messages())).not.toContain("[ran: ");
  } finally {
    try {
      writeFileSync(`${fixture.info.logPath}.replay-tools.json`, JSON.stringify(evidence, null, 2), { mode: 0o600 });
      console.info(`Replay tool-history evidence: ${fixture.info.logPath}.replay-tools.json`);
    } finally { await fixture.close(); }
    expect(existsSync(fixture.info.dataDir)).toBe(false);
  }
}, 120_000);
