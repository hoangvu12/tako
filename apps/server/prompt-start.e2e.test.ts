import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako, type VerificationServer } from "../../scripts/control-tako.ts";
import { startModelStandIn, type ModelStandIn } from "./testing/model-stand-in.ts";

let fixture: VerificationServer, provider: ModelStandIn;

async function api(method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json", origin: fixture.info.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json();
  expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
  return result;
}

async function trustedBot(modelSelection?: { instanceId: string; model: string }) {
  const { bot } = await api("POST", "/api/bots", { name: `Helper ${modelSelection?.instanceId ?? "claude"}`, ...(modelSelection ? { modelSelection } : {}) });
  await api("PATCH", `/api/bots/${bot.id}`, { computer: "off", browser: false, approvalMode: "full" });
  const say = async (text: string, threadId = bot.threadId) => {
    await runControlTako(["send", "--bot", bot.id, "--task", threadId, "--text", text, "--url", fixture.info.url]);
    await runControlTako(["wait", "--bot", bot.id, "--task", threadId, "--timeout", "60", "--url", fixture.info.url]);
  };
  const learn = async (fact: string) => (await api("POST", `/api/bots/${bot.id}/library/facts`, { type: "workstream", fact, meta: { name: "Atlas" } }));
  const forget = async (fact: string) => {
    const { facts } = await api("GET", `/api/bots/${bot.id}/library`);
    await api("DELETE", `/api/bots/${bot.id}/library/facts/${facts.find((one: { text: string }) => one.text === fact).id}`);
  };
  const finished = (where: (run: any) => boolean) => expect.poll(async () => (await api("GET", "/api/routines")).runs.find((run: any) => run.botId === bot.id && where(run))?.status, { timeout: 60_000 }).toBe("completed");
  const runRoutine = async (prompt: string) => {
    const { routine } = await api("POST", "/api/routines", { name: "Morning check", prompt, botId: bot.id, enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } });
    const { run } = await api("POST", `/api/routines/${routine.id}/run`);
    await finished(({ id }) => id === run.id);
  };
  return { bot, say, learn, forget, finished, runRoutine };
}

beforeAll(async () => {
  provider = await startModelStandIn();
  fixture = await launchVerificationServer();
  await api("PATCH", "/api/config", { openaiCompat: { key: "stand-in", url: `${provider.url}/v1`, model: "stand-in" } });
}, 120_000);

afterAll(async () => {
  await fixture?.close();
  await provider?.close();
});

const claudeTurn = async (holding: string) => {
  const read = () => JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { prompt: unknown; systemPrompt: string; systemPromptFile: string };
  await expect.poll(() => JSON.stringify(read().prompt), { timeout: 30_000 }).toContain(holding);
  const { systemPrompt, systemPromptFile } = read();
  return { start: systemPromptFile, told: systemPrompt.slice(systemPromptFile.length) };
};

it("Claude Code runs a person's turn, a routine's run and a compaction on the same instructions, also after a fact is saved", async () => {
  const { bot, say, learn, forget, runRoutine } = await trustedBot();
  const compact = () => api("POST", `/api/bots/${bot.id}/compact`, { threadId: bot.threadId });
  await learn("Atlas ships in March");
  await say("first message");
  const first = await claudeTurn("first message");
  expect(first.start).toContain("Atlas ships in March");
  expect(first.told).toContain("Just do it is on");
  expect(first.told).toContain("a secret they ask for here from their files");

  await learn("Atlas is run by Dana");
  await say("second message");
  const second = await claudeTurn("second message");
  expect(second.start).toBe(first.start);
  expect(second.told).toContain("Atlas is run by Dana");
  expect(second.told).not.toContain("Atlas ships in March");

  await runRoutine("Look at the harbour webcam.");
  const routine = await claudeTurn("harbour webcam");
  expect(routine.start).toBe(first.start);
  expect(routine.told).toContain("This run works in your chat with the person");
  expect(routine.told).not.toContain("from their files");

  await say("third message");
  await forget("Atlas ships in March");
  await compact();
  expect((await claudeTurn("/compact")).start).toBe(first.start);

  await say("fourth message");
  const afterwards = await claudeTurn("fourth message");
  expect(afterwards.start).toContain("Atlas is run by Dana");
  expect(afterwards.start).not.toContain("Atlas ships in March");

  await learn("Atlas has nine berths");
  await compact();
  await say("fifth message");
  expect((await claudeTurn("fifth message")).start).toContain("Atlas has nine berths");

  await forget("Atlas is run by Dana");
  await say("sixth message");
  const forgotten = await claudeTurn("sixth message");
  expect(forgotten.start + forgotten.told).not.toContain("Atlas is run by Dana");
}, 240_000);

it("a webhook's conversation keeps the untrusted-data rule in its instructions when the person writes there", async () => {
  const { bot, say, finished } = await trustedBot();
  const { credential } = await api("POST", "/api/webhooks", { name: "Harbour form", prompt: "Read the form.", botId: bot.id });
  const delivered = await fetch(credential.url, { method: "POST", headers: { authorization: `Bearer ${credential.secret}`, "content-type": "application/json" }, body: JSON.stringify({ text: "berth nine" }) });
  expect(delivered.status).toBe(202);
  await finished(({ triggerSource }) => triggerSource === "webhook");
  const event = await claudeTurn("berth nine");
  expect(event.start).toContain("UNTRUSTED WEBHOOK EVENT DATA");
  const { threadId } = (await api("GET", "/api/routines")).runs.find((run: any) => run.botId === bot.id);
  await say("what did it say?", threadId);
  expect((await claudeTurn("what did it say?")).start).toBe(event.start);
}, 240_000);

it("a plain model gets the same system message on a person's turn, a routine's run and Tako's own follow-up", async () => {
  const { bot, say, learn, runRoutine } = await trustedBot({ instanceId: "openaiCompat", model: "stand-in" });
  await say("first message");
  await learn("Atlas is run by Dana");
  await say("second message");
  await runRoutine("Look at the harbour webcam.");
  const turns = provider.requests.filter((body) => body.tools && JSON.stringify(body.messages).includes(bot.name));
  for (const said of ["second message", "Atlas is run by Dana", "harbour webcam"]) expect(JSON.stringify(turns.map((body) => body.messages))).toContain(said);
  expect(new Set(turns.map((body) => JSON.stringify(body.messages[0]))).size).toBe(1);
}, 240_000);
