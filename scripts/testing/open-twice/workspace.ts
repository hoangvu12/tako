import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { launchLinkedServers } from "../../../apps/server/testing/linked-servers.ts";
import { STAND_IN_KEYS } from "../../../apps/server/voice/stand-in/call.ts";
import { startDeepgramStandIn } from "../../../apps/server/voice/stand-in/deepgram.ts";
import { fixtureApi } from "../preview-fixture.ts";
import type { ChatsToSeed } from "./seed-chats.ts";

const READY_MS = 60_000;
const SEED_CHATS = fileURLToPath(new URL("./seed-chats.ts", import.meta.url));
const SKILLS = [["trip-notes", "Keep the notes of a trip in one place."], ["weekly-review", "Look back at the week and list what is still open."], ["plain-words", "Say it in plain words."]];
const ANY_ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const ONE_RUN = /(?<=\/usage\/traces\/)[^?]+\?at=\d+/;

interface NewBot { id: string; threadId: string }
export interface Workspace { url: string; opens: NewBot; shorten(address: string): string; close(): Promise<void> }

export async function openWorkspaceOnTwoComputers(dist: string): Promise<Workspace> {
  const voice = await startDeepgramStandIn();
  const closers: Array<() => Promise<unknown>> = [() => voice.stop()];
  const close = async () => { for (const end of closers.reverse()) await end(); };
  try {
    const linked = await launchLinkedServers(["desk", "laptop"], { scripted: true, env: { ...voice.env, TAKO_STATIC_DIR: dist } });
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
    for (const bot of (await listed()).filter((one) => one.defaultBot)) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true, name: "Olive" });
    const newBot = async (on: typeof api, name: string): Promise<NewBot> => (await on("POST", "/api/bots", { name, greeting: false })).bot;
    const [pepper, sage, remy] = [await newBot(api, "Pepper"), await newBot(api, "Sage"), await newBot(far, "Remy")];
    for (const [on, bot] of [[api, pepper], [far, remy]] as const) for (const [name, description] of SKILLS) {
      await on("POST", `/api/bots/${bot.id}/skill-template`, { name, description, source: "package:fixture", warnings: [], text: `---\nname: ${name}\ndescription: ${description}\n---\nWrite short sentences.\n`, enabled: true });
    }
    const trip = (await api("POST", `/api/bots/${pepper.id}/tasks`, { title: "Plan the trip", select: false })).task.threadId as string;

    await desk.stop();
    const chats: ChatsToSeed = { pepper, sage, trip };
    execFileSync(process.execPath, ["--experimental-strip-types", SEED_CHATS, JSON.stringify(chats)], { env: { ...process.env, TAKO_DATA_DIR: desk.dataDir, HOME: desk.dataDir }, stdio: ["ignore", "ignore", "pipe"] });
    await desk.start();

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
    writeFileSync(join(files, "ferry-times.txt"), "7:30 and 9:00\n".repeat(5_000));

    writeFileSync(desk.planPath, JSON.stringify({ [pepper.id]: { reply: "Rain in the afternoon." } }));
    await api("POST", `/api/bots/${pepper.id}/messages`, { threadId: trip, text: "What will the weather be?" });
    await until("a finished turn", async () => ((await api("GET", `/api/threads/${trip}/messages?limit=20`)).messages as Array<{ text?: string }>).some(({ text }) => text === "Rain in the afternoon."));
    await until("the bot of the other computer", async () => (await listed()).some(({ id }) => id === remy.id));

    const names = [[pepper.id, "{bot}"], [remy.id, "{far bot}"], [sage.id, "{other bot}"], [pepper.threadId, "{chat}"], [sage.threadId, "{other bot's chat}"], [trip, "{second chat}"], [desk.id, "{this computer}"], [laptop.id, "{other computer}"]] as const;
    return { url: desk.url, opens: pepper, shorten: (address) => names.reduce((said, [id, name]) => said.replaceAll(id, name), address.replace(ONE_RUN, "{run}")).replace(ANY_ID, "{id}"), close };
  } catch (error) {
    await close();
    throw error;
  }
}
