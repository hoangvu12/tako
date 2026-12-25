import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import type { WireCommand } from "../../packages/shared/bot-work.ts";

const KEY = ["sk", "ant", "api03", "q7".repeat(16)].join("-");
const QUICK = "echo quick";
const LONG = `echo using ${KEY}; i=0; while :; do i=$((i+1)); echo tick $i; /bin/sleep 0.5; done`;

it.skipIf(process.platform === "win32")("lists a command once it has run for 5 seconds, with its growing output, and stops it without ending the turn", async () => {
  const fixture = await launchVerificationServer({
    ...process.env,
    FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([QUICK, LONG].map((command) => ({ name: "Bash", input: { command, description: command === LONG ? "Count" : "Say quick" }, run: true }))),
    FAKE_CLAUDE_REPLIES: JSON.stringify(["Done counting."]),
  });
  const { url } = fixture.info;
  const api = async (method: string, path: string) => {
    const response = await fetch(url + path, { method, headers: { origin: url } });
    const body = await response.text();
    expect(body, `${method} ${path} keeps the key`).not.toContain(KEY);
    return JSON.parse(body);
  };
  const control = (args: string[]) => runControlTako([...args, "--url", url]) as Promise<any>;
  try {
    const { bot } = await control(["new-bot", "--name", "Counter"]);
    const threadId: string = bot.activeTaskId;
    const commands = async (): Promise<WireCommand[]> => {
      const { bots } = await api("GET", "/api/bots");
      return bots.find((one: { id: string }) => one.id === bot.id).tasks.find((task: { threadId: string }) => task.threadId === threadId).commands ?? [];
    };
    const sentAt = Date.now();
    await control(["send", "--bot", bot.id, "--text", "Count for me"]);
    await expect.poll(commands, { timeout: 20_000 }).toEqual([expect.objectContaining({ label: "Count", state: "running", canStop: true })]);
    expect(Date.now() - sentAt).toBeGreaterThan(5_000);

    const [{ id }] = await commands();
    const output = () => api("GET", `/api/threads/${threadId}/commands/${id}/output`);
    const early = await output();
    expect(early).toMatchObject({ state: "running", truncated: false });
    expect(early.text).toContain("tick 1\ntick 2\n");
    await expect.poll(async () => (await output()).text.length, { timeout: 10_000 }).toBeGreaterThan(early.text.length);

    expect(await api("POST", `/api/threads/${threadId}/commands/${id}/stop`)).toEqual({ stopping: true });
    await expect.poll(commands, { timeout: 10_000 }).toEqual([expect.objectContaining({ id, state: "stopped", canStop: false, endedAt: expect.any(Number) })]);
    expect((await output()).text).toContain("tick 2\n");
    expect((await control(["wait", "--bot", bot.id, "--timeout", "30"])).status).toBe("settled");
    const { messages } = await api("GET", `/api/threads/${threadId}/messages?limit=50`);
    expect(messages.some((message: { role: string; text?: string }) => message.role === "bot" && message.text === "Done counting.")).toBe(true);
  } finally {
    await fixture.close();
  }
}, 90_000);
