import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";
import { removeTempDir, waitForExit } from "./cleanup.ts";

type Frame = { type: string; message?: { content?: Array<{ type: string; text?: string; name?: string; input?: unknown; content?: unknown }> } };

it("plays a FAKE_CLAUDE_SCRIPT turn in order: separate messages, answered calls and a pause", async () => {
  const home = mkdtempSync(join(tmpdir(), "tako-claude-script-"));
  const script = [
    { text: "On it, comparing keyboards now." },
    { tool: { name: "mcp__agents__set_status", input: { status: "comparing keyboard reviews" } } },
    { tool: { name: "WebSearch", input: { query: "budget mechanical keyboards" }, output: "3 results" } },
    { text: "I'll send three picks once I've checked the prices." },
    { waitMs: 300 },
    { text: "My pick is the first one.\n---\nNothing was bought." },
  ];
  let child: ChildProcess | undefined;
  try {
    child = spawn(process.execPath, [fileURLToPath(new URL("fake-claude-cli.ts", import.meta.url)), "--output-format", "stream-json"], {
      cwd: home,
      env: { ...process.env, HOME: home, USERPROFILE: home, FAKE_CLAUDE_MODE: "happy", FAKE_CLAUDE_EXIT_AFTER_TURN: "1", FAKE_CLAUDE_SCRIPT: JSON.stringify(script) },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let stderr = "";
    child.stdout!.on("data", (chunk) => { out += chunk; });
    child.stderr!.on("data", (chunk) => { stderr += chunk; });
    const closed = new Promise<number | null>((resolve) => child!.once("close", (code) => resolve(code)));
    const startedAt = Date.now();
    child.stdin!.end(JSON.stringify({ type: "user", message: { role: "user", content: "best budget keyboards?" } }) + "\n");
    await closed;
    expect(child.exitCode, stderr).toBe(0);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(300);
    const frames: Frame[] = out.split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const played = frames.flatMap((frame) => (frame.type === "assistant" || frame.type === "user" ? frame.message?.content ?? [] : [])
      .map((block) => block.type === "text" ? `text:${block.text}` : block.type === "tool_use" ? `call:${block.name}` : `result:${String(block.content)}`));
    expect(played).toEqual([
      "text:On it, comparing keyboards now.",
      "call:mcp__agents__set_status", "result:ok",
      "call:WebSearch", "result:3 results",
      "text:I'll send three picks once I've checked the prices.",
      "text:My pick is the first one.\n---\nNothing was bought.",
    ]);
    expect(frames.at(-1)?.type).toBe("result");
  } finally {
    await waitForExit(child, { signal: "SIGTERM" });
    await removeTempDir(home);
  }
});

it("runs a message that came during a scripted turn, and that the turn did not read, as the next turn", async () => {
  const home = mkdtempSync(join(tmpdir(), "tako-claude-late-message-"));
  const file = (name: string) => join(home, name);
  const answerEverything = `require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(line).id, result: {} }) + "\\n");
  });`;
  writeFileSync(file("mcp.json"), JSON.stringify({ mcpServers: { agents: { command: process.execPath, args: ["-e", answerEverything], env: { TAKO_BOT_ID: "desk" } } } }));
  writeFileSync(file("system.txt"), "Only this disposable test fixture.");
  writeFileSync(file("plan.json"), JSON.stringify({ desk: { script: [
    { key: "order", match: ["ORDER"], readyFile: file("runs"), gateFile: file("gate"), reply: "Ordered." },
    { key: "refusal", match: ["REFUSED"], reply: "Noted." },
  ] } }));
  const say = (content: string) => `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
  let child: ChildProcess | undefined;
  try {
    child = spawn(process.execPath, [fileURLToPath(new URL("fake-claude-cli.ts", import.meta.url)), "--output-format", "stream-json", "--mcp-config", file("mcp.json"), "--append-system-prompt-file", file("system.txt")], {
      cwd: home,
      env: { ...process.env, HOME: home, USERPROFILE: home, FAKE_CLAUDE_MODE: "happy", FAKE_CLAUDE_ROOM_PLAN: file("plan.json"), FAKE_CLAUDE_STEER_RECEIVED: file("received") },
      stdio: ["pipe", "pipe", "inherit"],
    });
    let out = "";
    child.stdout!.on("data", (chunk) => { out += chunk; });
    const closed = new Promise<void>((resolve) => child!.once("close", () => resolve()));
    child.stdin!.write(say("ORDER: a table"));
    await expect.poll(() => existsSync(file("runs")), { timeout: 15_000 }).toBe(true);
    child.stdin!.end(say("REFUSED: no table"));
    await expect.poll(() => existsSync(file("received")), { timeout: 15_000 }).toBe(true);
    writeFileSync(file("gate"), "");
    await closed;
    const frames: Frame[] = out.split("\n").filter(Boolean).map((line) => JSON.parse(line));
    expect(frames.flatMap((frame) => frame.type === "assistant" ? frame.message?.content?.map((block) => block.text) ?? [] : frame.type === "result" ? ["result"] : []))
      .toEqual(["Ordered.", "result", "Noted.", "result"]);
  } finally {
    await waitForExit(child, { signal: "SIGTERM" });
    await removeTempDir(home);
  }
});
