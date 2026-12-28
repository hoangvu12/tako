import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { launchLinkedServers } from "../../../apps/server/testing/linked-servers.ts";
import { STAND_IN_KEYS } from "../../../apps/server/voice/stand-in/call.ts";
import { startDeepgramStandIn } from "../../../apps/server/voice/stand-in/deepgram.ts";
import { fixtureApi } from "../preview-fixture.ts";
import type { ChatsToSeed } from "./seed-chats.ts";

const READY_MS = 60_000;
const NO_INTERNET = new URL("./no-internet.mjs", import.meta.url).href;
const SEED_CHATS = fileURLToPath(new URL("./seed-chats.ts", import.meta.url));
const LONG_ENOUGH_FOR_A_BAR_MS = 400;
const THREE_DIGITS_OF_KB = 140_000;
const SKILLS = [["trip-notes", "Keep the notes of a trip in one place."], ["weekly-review", "Look back at the week and list what is still open."], ["plain-words", "Say it in plain words."]];
const FAKE_CLAUDE = fileURLToPath(new URL("../../../apps/server/testing/fake-claude-cli.ts", import.meta.url));
const COMMAND = { id: "count-shells", session: "fixture-session", line: "npm run count-shells" };
const STARTS_A_COMMAND = [
  { frame: { type: "assistant", message: { id: "m-command", role: "assistant", content: [{ type: "tool_use", id: "toolu_command", name: "Bash", input: { command: COMMAND.line, description: "Count the shells", run_in_background: true } }] } } },
  { frame: { type: "system", subtype: "task_started", session_id: COMMAND.session, task_id: COMMAND.id, tool_use_id: "toolu_command", task_type: "local_bash", is_backgrounded: true } },
  { frame: { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_command", content: `Command running in background with ID: ${COMMAND.id}` }] } } },
  { text: "I am counting the shells." }, { endTurn: true }, { untilRelease: true },
];
const ANSWERS = { instanceId: "claude", model: "claude-sonnet-5" };
const ANY_ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const ONE_RUN = /(?<=\/usage\/traces\/)[^?]+\?at=\d+/;

interface NewBot { id: string; threadId: string }
export interface Workspace { url: string; opens: NewBot; shorten(address: string): string; close(): Promise<void> }

export async function openWorkspaceOnTwoComputers(dist: string): Promise<Workspace> {
  const voice = await startDeepgramStandIn();
  const printed = mkdtempSync(join(tmpdir(), "tako-open-twice-commands-"));
  const closers: Array<() => unknown> = [() => voice.stop(), () => rmSync(printed, { recursive: true, force: true })];
  const close = async () => { for (const end of closers.reverse()) await end(); };
  try {
    const linked = await launchLinkedServers(["desk", "laptop"], { scripted: true, env: { ...voice.env, TAKO_STATIC_DIR: dist, NODE_OPTIONS: `--import ${NO_INTERNET}` } });
    closers.push(linked.close);
    const [desk, laptop] = linked.servers as [typeof linked.servers[number], typeof linked.servers[number]];
    const api = fixtureApi(desk.url, { headers: { origin: desk.url } }), far = fixtureApi(laptop.url, { headers: { origin: laptop.url } });
    const until = async (what: string, isThere: () => Promise<boolean>) => {
      for (const end = Date.now() + READY_MS; !(await isThere()); await delay(100)) if (Date.now() > end) throw new Error(`the fixture never had ${what}`);
    };

    await api("PUT", "/api/home", { home: desk.id });
    await api("PATCH", "/api/config", { language: "en", onboarding: { completedAt: new Date().toISOString(), version: 999 }, features: { advancedMode: true }, tts: { deepgramKey: STAND_IN_KEYS.good } });
    await api("PATCH", "/api/voice/settings", { callService: "deepgram" });
    const listed = async () => (await api("GET", "/api/bots?messages=0")).bots as Array<NewBot & { name: string; defaultBot?: unknown }>;
    for (const bot of (await listed()).filter((one) => one.defaultBot)) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true, name: "Olive", modelSelection: ANSWERS });
    const newBot = async (on: typeof api, name: string, modelSelection = ANSWERS): Promise<NewBot> => (await on("POST", "/api/bots", { name, greeting: false, modelSelection })).bot;
    const [basil, clove, pepper, sage, remy] = [await newBot(api, "Basil"), await newBot(api, "Clove"), await newBot(api, "Pepper"), await newBot(api, "Sage"), await newBot(far, "Remy")];
    for (const [on, bot] of [[api, pepper], [far, remy]] as const) for (const [name, description] of SKILLS) {
      await on("POST", `/api/bots/${bot.id}/skill-template`, { name, description, source: "package:fixture", warnings: [], text: `---\nname: ${name}\ndescription: ${description}\n---\nWrite short sentences.\n`, enabled: true });
    }
    const trip = (await api("POST", `/api/bots/${pepper.id}/tasks`, { title: "Plan the trip", select: false })).task.threadId as string;

    await desk.stop();
    const chats: ChatsToSeed = { basil, clove, pepper, sage, trip };
    execFileSync(process.execPath, ["--experimental-strip-types", SEED_CHATS, JSON.stringify(chats)], { env: { ...process.env, TAKO_DATA_DIR: desk.dataDir, HOME: desk.dataDir }, stdio: ["ignore", "ignore", "pipe"] });
    const configFile = join(desk.dataDir, "config.json"), config = JSON.parse(readFileSync(configFile, "utf8"));
    config.instances.counting = { driver: "claudeAgent", displayName: "Counting", config: { cli: FAKE_CLAUDE }, environment: { FAKE_CLAUDE_SCRIPT: JSON.stringify(STARTS_A_COMMAND), CLAUDE_CODE_TMPDIR: printed } };
    writeFileSync(configFile, JSON.stringify(config));
    await desk.start();
    const juno = await newBot(api, "Juno", { ...ANSWERS, instanceId: "counting" });

    await api("PATCH", `/api/bots/${pepper.id}`, { soul: "Be warm and brief." });
    const { file } = await api("GET", `/api/bots/${pepper.id}/soul`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "Be warm, brief and a little playful.\n");
    for (const fact of ["Keep answers short.", "Use metric units."]) await api("POST", `/api/bots/${pepper.id}/library/facts`, { type: "behavior", fact });
    await api("POST", "/api/routines", { name: "Morning weather", prompt: "Say what the weather will be.", botId: pepper.id, enabled: true, schedule: { type: "daily", time: "08:00", weekdays: [1, 2, 3, 4, 5] } });
    await api("POST", "/api/logins", { site: "example.com", username: "pepper", password: "fixture-only", bots: "all" });
    await api("POST", "/api/saved-secrets", { label: "Door code", bots: [pepper.id], value: "fixture-only" });
    await api("POST", "/api/vault/contacts", { name: "Alex", relation: "friend", emails: ["alex@example.com"], phones: [], addresses: [] });
    await api("POST", "/api/mcp/servers", { name: "notes", url: "http://127.0.0.1:9/mcp" });
    await api("POST", "/api/computers", { kind: "ssh", login: "key", name: "Studio box", address: "ubuntu@box.example.test:2222", secret: "-----BEGIN OPENSSH PRIVATE KEY-----\nfixture\n-----END OPENSSH PRIVATE KEY-----" });
    const files = join(desk.dataDir, "task-workspaces", pepper.id, pepper.threadId);
    mkdirSync(files, { recursive: true });
    writeFileSync(join(files, "ferry-times.txt"), "7:30 and 9:00\n".repeat(THREE_DIGITS_OF_KB / 14));

    writeFileSync(desk.planPath, JSON.stringify({ [pepper.id]: { script: [{ key: "weather", match: ["weather"], reply: "Rain in the afternoon.", steps: [
      { tool: "create_tracked_tasks", delayMs: LONG_ENOUGH_FOR_A_BAR_MS, arguments: { tasks: [{ title: "Compare two cabins", body: "Price and distance to the lake" }] } },
      { tool: "wait_until", arguments: { label: "the ferry tickets go on sale", kind: "time", minutes: 600, follow_up: "Say that the tickets are on sale." } },
    ] }] } }));
    await api("POST", `/api/bots/${pepper.id}/messages`, { threadId: trip, text: "What will the weather be?" });
    await until("a finished turn", async () => ((await api("GET", `/api/threads/${trip}/messages?limit=20`)).messages as Array<{ text?: string }>).some(({ text }) => text === "Rain in the afternoon."));
    await until("a task and a follow-up", async () => (await api("GET", "/api/tracked-tasks")).tasks.length === 1 && (await api("GET", "/api/waits")).waits.length === 1);
    const output = join(printed, `claude-${process.getuid!()}`, "project", COMMAND.session, "tasks");
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, `${COMMAND.id}.output`), Array.from({ length: 30 }, (_, line) => `shell ${line + 1} counted`).join("\n"));
    await api("POST", `/api/bots/${juno.id}/messages`, { threadId: juno.threadId, text: "Count the shells." });
    await until("a running command", async () => ((await api("GET", "/api/bots?messages=0")).bots as Array<{ id: string; tasks?: Array<{ commands?: unknown[] }> }>).some(({ id, tasks }) => id === juno.id && tasks?.some(({ commands }) => commands?.length)));
    await until("the bot of the other computer", async () => (await listed()).some(({ id }) => id === remy.id));

    const names = [[pepper.id, "{bot}"], [remy.id, "{far bot}"], [sage.id, "{other bot}"], [pepper.threadId, "{chat}"], [sage.threadId, "{other bot's chat}"], [trip, "{second chat}"], [desk.id, "{this computer}"], [laptop.id, "{other computer}"]] as const;
    return { url: desk.url, opens: pepper, shorten: (address) => names.reduce((said, [id, name]) => said.replaceAll(id, name), address.replace(ONE_RUN, "{run}")).replace(ANY_ID, "{id}"), close };
  } catch (error) {
    await close();
    throw error;
  }
}
