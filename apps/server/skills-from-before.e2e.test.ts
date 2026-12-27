import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { skillMd } from "./testing/app-skills.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

type Bot = { id: string; threadId: string; name: string; skillsOn?: string[]; skillsOff?: string[] };

it("a start on data with the one list for all bots gives each skill to the bots that had it, drops imported copies, and /name and a routine still find a bot's own", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "tako-skills-before-")), calls = join(scratch, "calls.json"), results = join(scratch, "results.jsonl"), dump = join(scratch, "dump.json");
  writeFileSync(calls, "[]");
  const server = await launchRestartableServer({ instances: { claude: { driver: "claudeAgent", config: { cli: join(import.meta.dirname, "testing", "fake-claude-cli.ts") },
    environment: { FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_TOOL_RESULTS: results, FAKE_CLAUDE_DUMP: dump } } } });
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${server.url}/api${path}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const answer = await response.json() as any;
    expect(response.ok, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(true);
    return answer;
  };
  const file = (...path: string[]) => join(server.dataDir, ...path);
  try {
    const make = async (name: string): Promise<Bot> => (await api("POST", "/bots", { name })).bot;
    const nova = await make("Nova"), quill = await make("Quill"), names = ["travel", "house", "pdf", "unused"];
    for (const name of names) await api("POST", `/bots/${nova.id}/skill-template`, { text: skillMd(name) });
    await server.stop();

    const listFile = file("skill-state", nova.id, "own-skills.json"), written = JSON.parse(readFileSync(listFile, "utf8")).skills as Array<{ name: string; revision: string }>;
    rmSync(listFile);
    const saved = written.map((skill) => ({ ...skill, id: `id-${skill.name}`, aliases: [], origins: [], source: "learn:conversation", ...(skill.name === "house" ? { everyBot: true } : {}),
      ...(skill.name === "pdf" ? { source: "~/.claude/skills/pdf", origins: [{ device: "d", app: "claudeCode", path: "/pdf", importedRevision: skill.revision }] } : {}),
      ...(skill.name === "unused" ? { source: `bot:${quill.id}` } : {}) }));
    mkdirSync(file("app-skills"), { recursive: true });
    writeFileSync(file("app-skills", "skills.json"), JSON.stringify({ skills: saved, earlier: [] }));
    const bots = JSON.parse(readFileSync(file("bots.json"), "utf8")) as Bot[];
    const switched: Record<string, Partial<Bot>> = { [nova.id]: { skillsOn: ["id-travel", "id-pdf"] }, [quill.id]: { skillsOn: ["id-pdf"], skillsOff: ["id-house"] } };
    writeFileSync(file("bots.json"), JSON.stringify(bots.map((bot) => ({ ...bot, ...switched[bot.id] }))));
    await server.start();

    const owned = async (bot: Bot) => Object.fromEntries(((await api("GET", `/bots/${bot.id}/skills`)).skills as Array<{ name: string; enabled: boolean }>).map(({ name, enabled }) => [name, enabled]));
    const shared = { [nova.id]: { travel: true, house: true }, [quill.id]: { unused: false } };
    for (const bot of [nova, quill]) expect(await owned(bot), bot.name).toEqual(shared[bot.id]);
    expect(existsSync(file("app-skills", "skills.json"))).toBe(false);

    await runControlTako(["send", "--bot", nova.id, "--task", nova.threadId, "--text", "/travel to Osaka", "--url", server.url]);
    await runControlTako(["wait", "--bot", nova.id, "--task", nova.threadId, "--timeout", "60", "--url", server.url]);
    expect(JSON.stringify(JSON.parse(readFileSync(dump, "utf8")).prompt)).toContain("The user ran your travel skill with /travel.");

    writeFileSync(calls, JSON.stringify([{ server: "agents", name: "read_skill", input: { name: "travel" } }]));
    await api("POST", "/routines", { name: "Trips", botId: nova.id, prompt: "Use the travel skill.", schedule: { type: "once", at: Date.now() + 2_000 } });
    await expect.poll(() => (existsSync(results) ? readFileSync(results, "utf8") : ""), { timeout: 60_000 }).toContain("Steps for travel.");

    await server.stop();
    await server.start();
    for (const bot of [nova, quill]) expect(await owned(bot), `${bot.name} after another start`).toEqual(shared[bot.id]);
  } finally {
    await server.close();
    await removeTempDir(scratch);
  }
}, 180_000);
