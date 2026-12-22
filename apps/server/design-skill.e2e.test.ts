import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlDusk } from "../../scripts/control-dusk.ts";
import { connectMcp } from "./testing/mounted-mcp.ts";

it("a turn carries one line of the design skill whatever it is about, and its pages open whole through read_skill", async () => {
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "hang" });
  const cli = (...args: string[]) => runControlDusk(args, { env: { DUSK_URL: fixture.info.url } }) as Promise<any>;
  try {
    const { bot } = await cli("new-bot", "--name", "Ledger");
    const turn = async (text: string) => {
      rmSync(fixture.fixtureDumpPath, { force: true });
      await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
      await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 15_000 }).toBe(true);
      const { systemPrompt, mcpConfig } = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8"));
      return { system: systemPrompt as string, designLines: (systemPrompt as string).split("\n").filter((line) => /design/i.test(line)), agents: mcpConfig.mcpServers.agents };
    };

    const plain = await turn("Summarise this week's notes");
    expect(plain.designLines).toEqual([expect.stringMatching(/^Built-in skill design \(open it with read_skill, name design\): /)]);
    const agents = connectMcp(plain.agents);
    try {
      await agents.request("initialize", { protocolVersion: "2024-11-05" });
      const read = async (args: object) => (await agents.request("tools/call", { name: "read_skill", arguments: args })).result!;
      const main = await read({ name: "design" });
      expect(main.content![0]!.text).toMatch(/^---\nname: design\n[\s\S]*Open the ones this job needs[\s\S]*read one with read_skill and file\): app-screens\.md, checking\.md, commands\.md, /);
      const commands = await read({ name: "design", file: "commands.md" });
      expect(commands.content![0]!.text).toBe(readFileSync(join(import.meta.dirname, "../../skills/design/commands.md"), "utf8"));
    } finally {
      await agents.close();
    }

    await cli("interrupt", "--bot", bot.id, "--task", bot.activeTaskId);
    await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30");
    const asked = await turn("Make a mockup of a landing page for the bake sale");
    expect(asked.designLines).toEqual(plain.designLines);
    expect(asked.system).not.toContain("<dusk-skill");
  } finally {
    await fixture.close();
  }
}, 90_000);
