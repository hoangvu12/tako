import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlDusk } from "../../scripts/control-dusk.ts";

it("shows a chat's context against the window Claude Code reports for its model", async () => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_CONTEXT_WINDOW: "1000000" });
  try {
    const { url } = fixture.info;
    const cli = (...args: string[]) => runControlDusk([...args, "--url", url]) as Promise<any>;
    const { bot } = await cli("new-bot", "--name", "Window probe");
    await cli("set-model", "--bot", bot.id, "--instance", "claude", "--model", "claude-opus-5");
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Hello");
    expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe("settled");
    const { bots } = await (await fetch(`${url}/api/bots`)).json() as any;
    const task = bots.find((one: any) => one.id === bot.id).tasks.find((one: any) => one.threadId === bot.activeTaskId);
    expect(task.usage.context).toEqual({ tokens: 12, window: 1_000_000 });
  } finally {
    await fixture.close();
  }
}, 60_000);
