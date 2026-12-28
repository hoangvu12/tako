import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vite-plus/test";
import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { openSse } from "./testing/sse.ts";
import { GENERAL_ACKS } from "./turn-beats.ts";

const ACK = "I'll compare this week's fares and find the cheapest";

it("acks real work once its first tool runs, labels the status line from the call, and tells the engine next turn", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "tako-turn-beats-"));
  const release = join(scratch, "release");
  const fixture = await launchVerificationServer({
    ...process.env,
    FAKE_CLAUDE_BEAT: ACK,
    FAKE_CLAUDE_RELEASE: release,
    FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "WebSearch", input: { query: "Delhi Goa flights this week" }, hold: true }]),
    FAKE_CLAUDE_REPLIES: JSON.stringify(["The cheapest fare is ₹3,900 on Friday.", "You're welcome."]),
  });
  const { url } = fixture.info;
  const control = (args: string[]) => runControlTako([...args, "--url", url]) as Promise<any>;
  const messages = async (threadId: string) => {
    const response = await fetch(`${url}/api/threads/${threadId}/messages?limit=100`, { headers: { origin: url } });
    return ((await response.json()) as any).messages as any[];
  };
  const stream = await openSse(`${url}/api/events`, { origin: url });
  try {
    const quickUpdatesOn = await fetch(`${url}/api/config`, { method: "PATCH", headers: { "content-type": "application/json", origin: url }, body: JSON.stringify({ features: { quickUpdates: true } }) });
    expect(quickUpdatesOn.status).toBe(200);
    const { bot } = await control(["new-bot", "--name", "Juno"]);
    const threadId = bot.activeTaskId;
    expect((await control(["send", "--bot", bot.id, "--task", threadId, "--text", "Research this week's cheapest Delhi to Goa fares"])).success).toBe(true);

    const ack = await vi.waitFor(async () => {
      const row = (await messages(threadId)).find((message) => message.role === "bot" && message.kind === "text" && message.text === ACK);
      if (!row) throw new Error("waiting for the ack");
      return row;
    }, { timeout: 20_000, interval: 200 });
    const asked = (await messages(threadId)).find((message) => message.role === "user");
    expect(ack).toMatchObject({ turnId: expect.any(String), requestMessageId: asked.id });
    const labels = stream.frames.filter((frame) => frame.kind === "runtime" && frame.event?.type === "turn.progress" && frame.event.label)
      .map((frame) => frame.event.label);
    expect(labels.join(" | ")).toMatch(/Searching for Delhi Goa flights/);

    writeFileSync(release, "go");
    expect((await control(["wait", "--bot", bot.id, "--task", threadId, "--timeout", "30"])).status).toBe("settled");
    const first = await messages(threadId);
    expect(first.filter((message) => message.text === ACK)).toHaveLength(1);
    expect(first.filter((message) => message.role === "bot" && message.kind === "text").map((message) => message.text)).toContain("The cheapest fare is ₹3,900 on Friday.");

    const thanks = await control(["send", "--bot", bot.id, "--task", threadId, "--text", "thanks"]);
    expect(thanks.success, JSON.stringify(thanks)).toBe(true);
    expect((await control(["wait", "--bot", bot.id, "--task", threadId, "--timeout", "30"])).status).toBe("settled");
    expect(existsSync(fixture.fixtureDumpPath)).toBe(true);
    const prompt = JSON.stringify(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).prompt);
    expect(prompt).toContain("these short updates were sent to them in your name");
    expect(prompt).toContain(ACK);
    expect((await messages(threadId)).filter((message) => message.text === ACK)).toHaveLength(1);
  } finally {
    stream.close();
    await fixture.close();
    removeTempDir(scratch);
  }
}, 120_000);

it("tells the writer what the chat was about and that a picture came along, and sends a general line when it can't tell", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "tako-turn-beats-"));
  const release = join(scratch, "release");
  const beatLog = join(scratch, "beats.jsonl");
  const offer = "There is a $50 credit for new accounts. Want me to claim it?";
  const fixture = await launchVerificationServer({
    ...process.env,
    FAKE_CLAUDE_BEAT: "GENERAL",
    FAKE_CLAUDE_BEAT_LOG: beatLog,
    FAKE_CLAUDE_RELEASE: release,
    FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "WebSearch", input: { query: "credits" }, hold: true }]),
    FAKE_CLAUDE_REPLIES: JSON.stringify([offer, "Claimed.", "It is a leaf.", "Looks fine."]),
  });
  const { url } = fixture.info;
  const control = (args: string[]) => runControlTako([...args, "--url", url]) as Promise<any>;
  const newBot = async (name: string) => (await control(["new-bot", "--name", name])).bot;
  const turn = async (bot: any, text: string) => {
    rmSync(release, { force: true });
    rmSync(beatLog, { force: true });
    const task = ["--bot", bot.id, "--task", bot.activeTaskId];
    expect((await control(["send", ...task, "--text", text])).success).toBe(true);
    const line = await vi.waitFor(async () => {
      const response = await fetch(`${url}/api/threads/${bot.activeTaskId}/messages?limit=100`, { headers: { origin: url } });
      const rows = ((await response.json()) as any).messages as any[];
      const asked = rows.findLastIndex((message) => message.role === "user");
      const row = rows.slice(asked).find((message) => message.role === "bot" && message.kind === "text");
      if (!row) throw new Error("waiting for the first line");
      return row.text as string;
    }, { timeout: 20_000, interval: 200 });
    const asked = (JSON.parse(readFileSync(beatLog, "utf8").split("\n")[0]!) as { prompt: string }).prompt;
    writeFileSync(release, "go");
    expect((await control(["wait", ...task, "--timeout", "30"])).status).toBe("settled");
    return { asked, line };
  };
  try {
    const quickUpdatesOn = await fetch(`${url}/api/config`, { method: "PATCH", headers: { "content-type": "application/json", origin: url }, body: JSON.stringify({ features: { quickUpdates: true } }) });
    expect(quickUpdatesOn.status).toBe(200);
    const juno = await newBot("Juno");
    const first = await turn(juno, "Find free credits I can get");
    expect(first.asked).not.toContain("$50 credit");

    const grab = await turn(juno, "ok grab it for me, control my pc");
    expect(grab.asked).toContain("Person: Find free credits I can get");
    expect(grab.asked).toContain(`Juno: ${offer}`);
    expect(grab.asked.split("ok grab it for me, control my pc")).toHaveLength(2);
    expect(GENERAL_ACKS).toContain(grab.line);

    const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const upload = await fetch(`${url}/api/attachments`, { method: "POST", headers: { "content-type": "image/png", origin: url }, body: pixel });
    const { path } = (await upload.json()) as { path: string };
    const check = await turn(await newBot("Quill"), `can u check this\n<attached-image path="${path}" name="photo.png" />`);
    expect(check.asked).toContain("A picture or file came with it. You have not seen what is in it.");
    expect(check.asked).not.toContain("$50 credit");
    expect(GENERAL_ACKS).toContain(check.line);
  } finally {
    await fixture.close();
    removeTempDir(scratch);
  }
}, 120_000);
