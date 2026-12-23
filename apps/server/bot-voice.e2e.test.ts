import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlDusk } from "../../scripts/control-dusk.ts";
import { VOICE_RULES } from "./bot-voice.ts";

const EM = String.fromCharCode(0x2014);
const POLL = { timeout: 30_000, interval: 50 };
// the guide sits under the prompt's "How you talk", so its headings go one level down
const casualGuide = readFileSync(new URL("./prompts/talking-style/casual.md", import.meta.url), "utf8").trim().replace(/^(#+) /gm, "#$1 ");

it("puts the person's talking style and the voice rules in every turn type, and cleans what bots write", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dusk-bot-voice-"));
  const markers = join(dir, "markers.json");
  writeFileSync(markers, JSON.stringify({
    "prefix-check": `Basil: Dinner plan is ready ${EM} want it @you?`,
  }));
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MARKER_REPLIES: markers });
  const { url } = fixture.info;
  const control = (...args: string[]) => runControlDusk([...args, "--url", url]) as Promise<any>;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, {
      method,
      headers: body === undefined ? { origin: url } : { "content-type": "application/json", origin: url },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json() as any;
    expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
    return result;
  };
  // SAFETY: the fake CLI writes exactly this shape; a missing or partial file reads as no dump yet
  const dump = () => { try { return JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { systemPrompt?: string; prompt?: unknown }; } catch { return undefined; } };
  const promptOf = () => JSON.stringify(dump()?.prompt ?? "");
  const replies = async (threadId: string) => ((await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[])
    .filter((message) => message.role === "bot" && message.kind === "text").map((message) => message.text as string);
  const expectVoice = (system: string) => {
    expect(system).toContain(casualGuide);
    expect(system).toContain(VOICE_RULES);
    expect(system).not.toMatch(/write @you\b/);
  };
  try {
    await api("PUT", "/api/config", { talkingStyle: "casual", profile: { name: "Sam" } });
    const basil = (await control("new-bot", "--name", "Basil")).bot as { id: string; activeTaskId: string };

    // 1:1
    await control("send", "--bot", basil.id, "--text", "What's for dinner?");
    await control("wait", "--bot", basil.id, "--timeout", "30");
    expectVoice(dump()?.systemPrompt ?? "");

    // a routine run
    const routine = (await api("POST", "/api/routines", { name: "Dinner check-in", prompt: "Dinner check-in: reply with one line.", botId: basil.id,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } })).routine;
    const { run } = await api("POST", `/api/routines/${routine.id}/run`);
    await expect.poll(async () => (await api("GET", "/api/routines")).runs.find((item: any) => item.id === run.id)?.status, POLL).toBe("completed");
    expect(promptOf()).toContain("Dinner check-in");
    expectVoice(dump()?.systemPrompt ?? "");

    await control("send", "--bot", basil.id, "--text", "prefix-check");
    await expect.poll(async () => (await replies(basil.activeTaskId)).at(-1), POLL).toBe("Dinner plan is ready, want it?");
  } finally {
    await fixture.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 180_000);
