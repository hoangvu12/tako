import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";

it("shows a chat's context against the window Claude Code reports, keeping the token counts of a turn whose result has none", async () => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_CONTEXT_WINDOW: "1000000", FAKE_CLAUDE_RESULT_USAGE: "none" });
  try {
    const { url } = fixture.info;
    const cli = (...args: string[]) => runControlTako([...args, "--url", url]) as Promise<any>;
    const { bot } = await cli("new-bot", "--name", "Window probe");
    await cli("set-model", "--bot", bot.id, "--instance", "claude", "--model", "claude-opus-5");
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Hello");
    expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe("settled");
    const { bots } = await (await fetch(`${url}/api/bots`)).json() as any;
    const task = bots.find((one: any) => one.id === bot.id).tasks.find((one: any) => one.threadId === bot.activeTaskId);
    expect(task.usage.context).toEqual({ tokens: 12, window: 1_000_000 });
    expect(task.usage).toMatchObject({ input: 12, output: 5, cachedInput: 2 });
  } finally {
    await fixture.close();
  }
}, 60_000);

it("measures a running turn against the window of the model it runs on, also right after the model was changed", async () => {
  const gates = mkdtempSync(join(tmpdir(), "tako-window-")), release = join(gates, "release");
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_RELEASE: release, FAKE_CLAUDE_SCRIPT: JSON.stringify([
    { frame: { type: "assistant", message: { id: "call-1", content: [{ type: "text", text: "Reading." }], usage: { input_tokens: 150_000, output_tokens: 5 } } } }, { untilRelease: true },
  ]) });
  try {
    const { url } = fixture.info;
    const cli = (...args: string[]) => runControlTako([...args, "--url", url]) as Promise<any>;
    const { bot } = await cli("new-bot", "--name", "Window switch");
    const task = async () => ((await (await fetch(`${url}/api/bots`)).json()) as any).bots.find((one: any) => one.id === bot.id).tasks.find((one: any) => one.threadId === bot.activeTaskId);
    for (const [model, window] of [["claude-haiku-5-5", 1_000_000], ["claude-haiku-4-5", 200_000]] as const) {
      rmSync(release, { force: true });
      await cli("set-model", "--bot", bot.id, "--instance", "claude", "--model", model);
      await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Read it.");
      await expect.poll(async () => { const { busy, usage } = await task(); return { busy, context: usage?.context }; }, { timeout: 15_000 }).toEqual({ busy: true, context: { tokens: 150_000, window } });
      writeFileSync(release, "");
      expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe("settled");
      expect((await task()).usage.context.window).toBe(window);
    }
  } finally {
    await fixture.close();
    rmSync(gates, { recursive: true, force: true });
  }
}, 90_000);
