import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, expect, it, vi } from "vite-plus/test";

import { move, movedThere, moves, runsThere, stayedHere, threadIn } from "./testing/moved-threads.ts";
import { bots, folderThere, here, home, placeOf, projectsOnTwoComputers, repository, there } from "./testing/projects-on-two-computers.ts";
import { soon, type ScriptedBot } from "./testing/scripted-bots.ts";
import { setMode } from "./testing/permission-mode.ts";
import { signInAsPerson } from "./testing/your-computer.ts";

projectsOnTwoComputers();

beforeAll(() => setMode(here.url, "supervised"));

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "testing", "fake-claude-cli.ts");
const openCard = async (thread: ScriptedBot) => (await bots.messages(here, thread.threadId)).map(({ card }) => card).find((card) => card?.requestId && !card.answered);
async function askedToMove(name: string): Promise<ScriptedBot> {
  const thread = await threadIn(await bots.bot(here, name), repository(name.toLowerCase()), name);
  bots.script(thread,
    { key: `${name}-ask`, match: [`${name} MOVE`], steps: [{ tool: "tako_action", arguments: { action: "thread.move-to-device", input: { id: thread.id, threadId: thread.threadId, device: "server-a" } }, anyOutcome: true }], reply: "Asked." },
    { key: `${name}-on`, match: ["This thread runs on server-a now"], reply: "I'm on server-a now." });
  await bots.say(thread, `${name} MOVE`);
  await vi.waitFor(async () => expect(await openCard(thread)).toBeDefined(), { timeout: 15_000, interval: 100 });
  return thread;
}
async function answer(thread: ScriptedBot, behavior: "allow" | "deny"): Promise<void> {
  const { requestId } = (await openCard(thread))!;
  const response = await fetch(`${here.url}/api/threads/${thread.threadId}/respond`, { method: "POST", headers: { "content-type": "application/json", ...await signInAsPerson(here.url) }, body: JSON.stringify({ requestId, behavior }) });
  expect(response.status).toBeLessThan(300);
}

it("asks with a card when the bot moves its own thread, and goes on there after a yes", async () => {
  const thread = await askedToMove("Bramble");
  expect(await openCard(thread)).toMatchObject({ title: expect.stringMatching(/move this thread to server-a/i), subtitle: "The chat, its commits and its unfinished changes go along. .env files stay here." });
  await answer(thread, "allow");
  await runsThere(thread);
  await soon(() => bots.turns(there).filter(({ planKey }) => planKey === "Bramble-on").length).toEqual(1);
  await movedThere(thread, "Bramble");
});

it("stays after a no", async () => {
  const thread = await askedToMove("Thistle");
  await answer(thread, "deny");
  await bots.settledThread(thread, thread.threadId);
  expect((await placeOf(here, thread.threadId))?.hostedOn).toBeUndefined();
  expect(await moves(thread)).toEqual([]);
});

it("keeps a bot off a computer bots may never use, and lets the person move the thread there", async () => {
  const thread = await askedToMove("Yarrow");
  const mayUse = async (may: "always" | "never") => (await fetch(`${there.url}/api/computer-use/${there.id}`, { method: "PUT", headers: { "content-type": "application/json", ...await signInAsPerson(there.url) }, body: JSON.stringify({ may }) })).status;
  expect(await mayUse("never")).toBe(200);
  await answer(thread, "allow");
  await vi.waitFor(async () => expect(await moves(thread)).toMatchObject([{ state: "stayed" }]), { timeout: 20_000 });
  const asPerson = await fetch(`${here.url}/api/bots/${thread.id}/tasks/${thread.threadId}/device`, { method: "POST", headers: { "content-type": "application/json", ...await signInAsPerson(here.url) }, body: JSON.stringify({ device: "server-a" }) });
  expect(asPerson.status).toBe(200);
  await runsThere(thread);
  expect(await mayUse("always")).toBe(200);
});

it("takes the files of the chat along", async () => {
  const thread = await threadIn(await bots.bot(here, "Poppy"), repository("poppy"), "Poppy");
  const upload = await fetch(`${here.url}/api/files?name=beds.txt`, { method: "POST", headers: { "content-type": "text/plain" }, body: "beds" });
  const { path } = await upload.json() as { path: string };
  bots.script(thread, { key: "poppy-file", match: ["Poppy FILE"], reply: "Seen." });
  await bots.say(thread, `Poppy FILE\n\n<attached-file path="${path}" name="beds.txt" />`);
  await soon(() => bots.ran("poppy-file")).toEqual(1);
  await bots.settledThread(thread, thread.threadId);
  expect(await move(thread)).toMatchObject({ status: 200 });
  await movedThere(thread, "Poppy");
  expect(readFileSync(join(there.dataDir, "attachments", basename(path)), "utf8")).toBe("beds");
});

it("stays when more than 50 MB would have to go along", async () => {
  const folder = repository("quarry"), thread = await threadIn(await bots.bot(here, "Quarry"), folder, "Quarry");
  const noise = Buffer.concat(Array.from({ length: 832 }, () => crypto.getRandomValues(Buffer.alloc(65_536))));
  writeFileSync(join(folder, "stone.bin"), noise);
  expect(await move(thread)).toMatchObject({ status: 200 });
  await stayedHere(thread, "Quarry", /50 MB/);
});

it("refuses a computer that is off or has no AI signed in", async () => {
  const thread = await threadIn(await bots.bot(here, "Sorrel"), repository("sorrel"), "Sorrel");
  await there.stop();
  expect(await move(thread)).toMatchObject({ body: { error: expect.stringContaining("server-a is offline") } });
  const signedOut = join(home(there), "signed-out"), config = join(there.dataDir, "config.json");
  mkdirSync(signedOut, { recursive: true });
  writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")), instances: { claude: { driver: "claudeAgent", config: { cli: FAKE_CLI, configDir: signedOut }, environment: { FAKE_CLAUDE_AUTH: "file" } } } }));
  await there.start();
  await vi.waitFor(async () => expect(await move(thread)).toMatchObject({ status: 409, body: { error: expect.stringContaining("No AI is signed in on server-a") } }), { timeout: 15_000 });
  expect(folderThere(thread.threadId)).toBeUndefined();
});
