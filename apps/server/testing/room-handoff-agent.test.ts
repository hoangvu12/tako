import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vite-plus/test";
import { removeTempDir } from "./cleanup.ts";
import { ownTurnText, runRoomHandoffAgent } from "./room-handoff-agent.ts";

async function withMcp(script: string, test: (run: () => Promise<string>, dir: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "tako-handoff-process-"));
  const config = join(dir, "mcp.json");
  const prompt = join(dir, "system.txt");
  const plan = join(dir, "plan.json");
  writeFileSync(config, JSON.stringify({ mcpServers: { agents: {
    command: process.execPath, args: ["-e", script], env: { TAKO_BOT_ID: "fixture", FIXTURE_HOME: dir },
  } } }));
  writeFileSync(prompt, "Only this disposable test fixture.");
  writeFileSync(plan, JSON.stringify({ fixture: { reply: "Completed fixture" } }));
  try { await test(() => runRoomHandoffAgent(["--mcp-config", config, "--append-system-prompt-file", prompt], plan), dir); }
  finally { await removeTempDir(dir); }
}

// Answers every request, as an agents server that has nothing to say does.
const RESPONDER = `require("node:readline").createInterface({ input: process.stdin }).on("line", line => {
  const request = JSON.parse(line);
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: request.id, result: {} }) + "\\n");
});`;

it("reads a turn's own words: a replayed history, recalled passages and the name of the thread it was opened from are not the turn's", () => {
  const replayed = "[This conversation received an update outside your provider session. The complete current history follows so you can use that update in your next response:]\n\nUser: OTHER-JOB\n\n[Now reply to the user's latest message:]\n\nTHIS-JOB";
  expect(ownTurnText({ message: { content: replayed } })).toBe("\n\nTHIS-JOB");
  const recalled = "Recalled for this message: passages from your own memory files and earlier conversations: OTHER-JOB\n[end of recalled passages: the message follows]\nTHIS-JOB";
  expect(ownTurnText({ message: { content: [{ type: "text", text: recalled }] } })).toBe("\nTHIS-JOB");
  const opened = "[Thread you opened yourself from #OTHER-JOB. The request below is your own words, not the person's: do the work here and end with a clear result they can read.]\n\nTHIS-JOB";
  expect(ownTurnText({ message: { content: opened } })).toBe("\n\nTHIS-JOB");
});

it("runs the script entry a turn was itself asked for, a one-shot entry once, and refuses a turn nobody scripted", () => withMcp(RESPONDER, async (_run, dir) => {
  const plan = join(dir, "plan.json");
  writeFileSync(plan, JSON.stringify({ fixture: { script: [
    { key: "loop", repeat: true, match: ["LOOP"], reply: "looped" },
    { key: "job", match: ["JOB"], reply: "job done" },
  ] } }));
  const turn = (text: string) => runRoomHandoffAgent(["--mcp-config", join(dir, "mcp.json"), "--append-system-prompt-file", join(dir, "system.txt")], plan, { message: { content: text } });
  await expect(turn("User: JOB\n\n[Now reply to the user's latest message:]\n\nLOOP")).resolves.toBe("looped");
  await expect(turn("JOB: build it")).resolves.toBe("job done");
  await expect(turn("JOB: build it")).rejects.toThrow("Unplanned fixture turn for fixture: JOB: build it");
  await expect(turn("LOOP")).resolves.toBe("looped");
  const evidence = readFileSync(`${plan}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  expect(evidence.map((record) => record.planKey ?? (record.unplanned ? "unplanned" : null))).toEqual(["loop", "job", "unplanned", "loop"]);
}));

it("leaves a one-shot entry to the next turn when its turn was cut off from outside, but not when the script made it fail", () => withMcp(`require("node:fs").writeFileSync(process.env.FIXTURE_HOME + "/helper", String(process.pid)); ${RESPONDER}`, async (_run, dir) => {
  const plan = join(dir, "plan.json"), waits = join(dir, "waits"), goesOn = join(dir, "goes-on");
  writeFileSync(plan, JSON.stringify({ fixture: { script: [
    { key: "job", match: ["JOB"], readyFile: waits, gateFile: goesOn, reply: "job done" },
    { key: "bad", match: ["BAD"], failWith: "Signed out" },
  ] } }));
  const turn = (text: string) => runRoomHandoffAgent(["--mcp-config", join(dir, "mcp.json"), "--append-system-prompt-file", join(dir, "system.txt")], plan, { message: { content: text } });
  const cutOff = expect(turn("JOB")).rejects.toThrow("Fixture MCP exited unexpectedly");
  await vi.waitFor(() => expect(existsSync(waits)).toBe(true), { timeout: 10_000 });
  process.kill(Number(readFileSync(join(dir, "helper"), "utf8")));
  await cutOff;
  writeFileSync(goesOn, "");
  await expect(turn("JOB")).resolves.toBe("job done");
  await expect(turn("JOB")).rejects.toThrow("Unplanned fixture turn");
  await expect(turn("BAD")).rejects.toThrow("Signed out");
  await expect(turn("BAD")).rejects.toThrow("Unplanned fixture turn");
}));

it("runs a turn that starts while its script is half written, once the rest is there", () => withMcp(RESPONDER, async (run, dir) => {
  const plan = join(dir, "plan.json"), script = JSON.stringify({ fixture: { reply: "Read the whole script" } });
  writeFileSync(plan, script.slice(0, 20));
  const turn = run();
  writeFileSync(plan, script);
  await expect(turn).resolves.toBe("Read the whole script");
}));
