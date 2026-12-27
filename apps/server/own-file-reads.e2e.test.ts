import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer } from "../../scripts/control-tako.ts";
import { setMode } from "./testing/permission-mode.ts";

// The reads asked about are a POSIX shell's commands on POSIX paths.
it.skipIf(process.platform === "win32")("answers a bot's reads on Supervised and for a Read-only bot with no card, and still asks before anything else", async () => {
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "hang" });
  const { url, dataDir } = fixture.info;
  const sockets: Socket[] = [];
  const api = async (method: string, path: string, body?: unknown, status = 200) => {
    const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) });
    const result = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(result)}`).toBe(status);
    return result;
  };
  const messages = async (thread: string): Promise<any[]> => (await api("GET", `/api/threads/${thread}/messages?limit=100`)).messages;
  const card = async (thread: string, id: string) => (await messages(thread)).find((message) => message.card?.requestId === id)?.card;
  const ask = async (socketPath: string, tool: string, input: Record<string, unknown>) => {
    const socket = connect(socketPath);
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => { socket.once("connect", resolve); socket.once("error", reject); });
    const id = randomUUID();
    let buffer = "";
    const reply = new Promise<any>((resolve, reject) => {
      socket.once("error", reject);
      socket.on("data", (chunk) => {
        buffer += chunk;
        if (buffer.includes("\n")) resolve(JSON.parse(buffer.split("\n")[0]!));
      });
    });
    void reply.catch(() => {});
    socket.write(JSON.stringify({ t: "ask", id, tool, input }) + "\n");
    return { id, reply };
  };
  try {
    const bot = (await api("POST", "/api/bots", { name: "Own files fixture", soul: "Answer plainly.", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } }, 201)).bot;
    await setMode(url, "supervised");
    const own = join(dataDir, "workspaces", bot.id);
    const revision = join(own, "skills", ".revisions", "a".repeat(64));
    mkdirSync(revision, { recursive: true });
    writeFileSync(join(revision, "SKILL.md"), "# Morning email\n");
    writeFileSync(join(own, "MEMORY.md"), "notes\n");
    const soul = join(dataDir, "bots", bot.id, "SOUL.md");
    await expect.poll(() => existsSync(soul)).toBe(true);

    const dump = join(dataDir, "fake-claude-dump.json");
    rmSync(dump, { force: true });
    await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Hold this turn while its reads are asked about." }, 202);
    await expect.poll(() => existsSync(dump), { timeout: 15_000 }).toBe(true);
    const socket = JSON.parse(readFileSync(dump, "utf8")).askSocket as string;

    for (const [tool, input] of [
      ["Bash", { command: `cat ${soul}` }],
      ["Bash", { command: `head -n 20 ${join(revision, "SKILL.md")}` }],
      ["Bash", { command: `grep -rn "notes" ${own}` }],
      ["Read", { file_path: soul }],
    ] as const) {
      const asked = await ask(socket, tool, input);
      expect(await asked.reply, `${tool} ${JSON.stringify(input)}`).toMatchObject({ id: asked.id, behavior: "allow" });
      expect(await card(bot.threadId, asked.id)).toBeUndefined();
    }
    await expect.poll(async () => (await api("GET", "/api/decisions")).decisions.filter((row: any) => row.source === "own-files").length).toBe(4);

    const readsElsewhere = [
      ["Read", { file_path: join(dataDir, "config.json") }],
      ["Grep", { pattern: "notes", path: dataDir }],
      ["Glob", { pattern: "**/*.md", path: dataDir }],
      ["WebFetch", { url: "https://shop.example/prices", prompt: "What does it cost?" }],
      ["WebSearch", { query: "green tea prices" }],
    ] as const;
    const answeredWithNoCard = async () => {
      for (const [tool, input] of readsElsewhere) {
        const asked = await ask(socket, tool, input);
        expect(await asked.reply, `${tool} ${JSON.stringify(input)}`).toMatchObject({ id: asked.id, behavior: "allow" });
        expect(await card(bot.threadId, asked.id)).toBeUndefined();
      }
    };
    await answeredWithNoCard();

    for (const [tool, input] of [
      ["Bash", { command: `rm ${join(own, "MEMORY.md")}` }],
      ["Bash", { command: `cat ${soul} | sh` }],
      ["Bash", { command: "git status" }],
      ["Write", { file_path: join(dataDir, "elsewhere.txt"), content: "changed" }],
    ] as const) {
      const asked = await ask(socket, tool, input);
      await expect.poll(async () => Boolean(await card(bot.threadId, asked.id)), { timeout: 10_000 }).toBe(true);
    }

    await fetch(`${url}/api/bots/${bot.id}`, { method: "PATCH", headers: { origin: url, "sec-fetch-site": "same-origin", "content-type": "application/json" }, body: JSON.stringify({ approvals: "read-only" }) });
    expect((await api("GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === bot.id).approvals).toBe("read-only");
    await answeredWithNoCard();
    const change = await ask(socket, "Write", { file_path: join(dataDir, "elsewhere.txt"), content: "changed" });
    expect(await change.reply).toMatchObject({ id: change.id, behavior: "deny" });
    expect(await card(bot.threadId, change.id)).toBeUndefined();
    await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
  } finally {
    for (const socket of sockets) socket.destroy();
    await fixture.close();
  }
}, 120_000);
