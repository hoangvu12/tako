import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeAll, expect, it } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import type { BotRecord, Message, TaskRecord } from "./store.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 60_000, interval: 250 };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const AT = Date.now() - 86_400_000;

type BotMayDiffer =
  | "id" | "threadId" | "tasks" | "movedTo"
  | "cwd" | "browserProfile" | "macControl" | "phoneApps" | "computer" | "vpsAlias"
  | "resumeCursors" | "approvalGrant" | "lastProfileRequestId" | "lastTeamSetupReceipt" | "busy" | "activity" | "soulHash" | "soulDrift"
  | "waitingForTeammates" | "mainThreadId" | "yourAccess"
  | "defaultBot" | "teamBot" | "teamCopyOf";
type ChatMayDiffer =
  | "resumeCursors" | "lastInstanceId" | "handedMessages" | "appliedCompactionId" | "contextFloor" | "lastContextModel" | "cacheExpiresAt" | "cacheKeepWarm"
  | "busy" | "activity" | "turnStartedAt" | "jobs" | "hostedOn"
  | "waitingForTeammates" | "sharedChat" | "openAsks" | "inboxChangedAt";
const BOT_MAY_DIFFER = new Set<string>(["avatarUrl", "cwd", "browserProfile", "macControl", "phoneApps", "resumeCursors", "movedTo", "soulHash", "soulDrift", "tasks"]);
const CHAT_MAY_DIFFER = new Set<string>(["resumeCursors", "lastInstanceId", "handedMessages", "appliedCompactionId", "contextFloor", "lastContextModel", "cacheExpiresAt"]);

type EveryBotField = Required<Omit<BotRecord, BotMayDiffer>>;
type EveryChatField = Required<Omit<TaskRecord, ChatMayDiffer>>;

let linked: LinkedServers;
let laptopC: LinkedServer;
let desktopF: LinkedServer;
let serverA: LinkedServer;

async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
async function ok(...asked: Parameters<typeof api>): Promise<any> {
  const answer = await api(...asked);
  expect(answer.status, `${asked[1]} ${asked[2]}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}
const botOn = async (server: LinkedServer, id: string) => ((await ok(server, "GET", "bots?messages=0", undefined, { [OWN_ONLY_HEADER]: "1" })).bots as any[]).find((bot) => bot.id === id);
const messagesOn = async (server: LinkedServer, threadId: string) => (await ok(server, "GET", `threads/${threadId}/messages?limit=200`, undefined, { [OWN_ONLY_HEADER]: "1" })).messages as any[];
const moveState = async (server: LinkedServer, id: string) => (await ok(server, "GET", `device-moves/${id}`)).move?.state;
const folderOf = (server: LinkedServer, bot: string, path = "") => join(server.dataDir, "workspaces", bot, path);
const write = (server: LinkedServer, bot: string, path: string, text: string) => {
  mkdirSync(dirname(folderOf(server, bot, path)), { recursive: true });
  writeFileSync(folderOf(server, bot, path), text);
};

async function startMove(bot: string, from: LinkedServer, to: LinkedServer): Promise<void> {
  const asked = await api(from, "POST", `device-moves/${bot}`, { deviceId: to.id });
  expect(asked.status === 409 ? await api(from, "POST", `device-moves/${bot}`, { deviceId: to.id, confirm: asked.body.confirm }) : asked).toMatchObject({ status: 202 });
}
async function moved(bot: string, from: LinkedServer, to: LinkedServer): Promise<void> {
  await startMove(bot, from, to);
  await expect.poll(() => moveState(from, bot), POLL).toMatch(/^(?:moved|failed)$/u);
  expect((await ok(from, "GET", `device-moves/${bot}`)).move).toEqual({ state: "moved", device: { id: to.id, name: to.host } });
}

const botsOnDisk = (server: LinkedServer) => JSON.parse(readFileSync(join(server.dataDir, "bots.json"), "utf8")) as BotRecord[];
function onDisk(server: LinkedServer, bot: string) {
  const record = botsOnDisk(server).find((one) => one.id === bot);
  if (!record) return null;
  const db = new DatabaseSync(join(server.dataDir, "messages.db"), { readOnly: true });
  try {
    const messages = Object.fromEntries(record.tasks!.map(({ threadId }) => [threadId, {
      rows: db.prepare("SELECT json FROM messages WHERE thread_id = ? ORDER BY at, id").all(threadId).map((row) => JSON.parse(row.json as string)),
      leaf: (db.prepare("SELECT active_leaf_id FROM thread_state WHERE thread_id = ?").get(threadId) as { active_leaf_id: string } | undefined)?.active_leaf_id ?? null,
    }]));
    return JSON.parse(JSON.stringify({ record, messages }).replaceAll(server.dataDir, "<data>")) as { record: BotRecord; messages: typeof messages };
  } finally { db.close(); }
}
const without = (record: object, names: ReadonlySet<string>) => Object.fromEntries(Object.entries(record).filter(([name]) => !names.has(name)));
function whole(server: LinkedServer, bot: string) {
  const held = onDisk(server, bot);
  return held && { bot: without(held.record, BOT_MAY_DIFFER), avatar: readFileSync(join(server.dataDir, "attachments", basename(held.record.avatarUrl!))), chats: held.record.tasks!.map((chat) => without(chat, CHAT_MAY_DIFFER)), messages: held.messages };
}

beforeAll(async () => {
  linked = await launchLinkedServers(["laptop-c", "desktop-f", "server-a"], { scripted: true, wires: true });
  [laptopC, desktopF, serverA] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

const lettingThrough: Array<() => void> = [];
afterEach(() => { for (const letThrough of lettingThrough.splice(0)) letThrough(); });
function heldAtFirst(route: string) {
  const { passed, hold } = linked.wires[1]!;
  const before = passed.filter((one) => one.route === route).length;
  const letThrough = hold((one) => one.route === route);
  lettingThrough.push(letThrough);
  return { letThrough, reached: () => expect.poll(() => passed.filter((one) => one.route === route).length, POLL).toBeGreaterThan(before) };
}

function messagesWithEverything(picture: string, file: string, friend: string): Message[] {
  const rows: Array<Omit<Message, "id" | "at" | "parentId">> = [
    { role: "user", kind: "text", text: `What is this?\n\n<attached-image path="${picture}" name="leaf.png" />`, media: { [basename(picture)]: { w: 1, h: 1 } }, sender: { name: "Sam", id: "person-1" }, sendId: "send-1", reactions: [{ emoji: "🌱", by: "bot", name: "Kestrel", at: AT }] },
    { role: "bot", kind: "text", text: "Basil.", turnId: "turn-1", requestMessageId: "m0", turnSucceeded: true, turnTerminal: true, turnCompletedAt: AT + 1, quickReply: "Looking", media: { [basename(picture)]: { w: 1, h: 1 } }, reactions: [{ emoji: "👍", by: "user", at: AT + 2 }],
      attachments: [{ kind: "image", path: picture, mime: "image/png", name: "leaf.png" }, { kind: "file", path: file, mime: "text/plain", name: "beds.txt", bytes: 4 }] },
    { role: "bot", kind: "options", card: { title: "Water it?", subtitle: "Every morning", options: ["Yes", "No"], requestType: "question", requestId: "ask-1", answered: "Yes", answeredText: "Yes, but not on Sundays" } },
    { role: "user", kind: "text", text: "👍", reaction: "👍", replyToId: "m1", via: "api", relayed: true },
    { role: "bot", kind: "activity", text: "", tool: { name: "read_file", ok: true, input: "{}", output: "tulips", ms: 12, itemId: "item-1", label: "Read a file", summary: "tulips" } },
    { role: "bot", kind: "activity", tool: { name: "Messaged @Finch", ok: true }, comm: { groupId: "pair-1", withBotId: friend, withName: "Finch", withColor: "blue" } },
    { role: "user", kind: "text", text: "Never mind", requestCancelled: true, steered: true, sender: { name: "Alex", id: "person-2", member: true } },
    { role: "bot", kind: "text", text: "Fine.", from: { botId: friend, name: "Finch", color: "blue" }, webhookPost: true },
  ];
  return rows.map((row, index) => ({ ...row, id: `m${index}`, at: AT + index, parentId: index ? `m${index - 1}` : null }));
}

it("carries a bot with something in every field of its record, its chats and its messages, there and back", async () => {
  const [{ bot }, { bot: friend }] = [await ok(laptopC, "POST", "bots", { name: "Kestrel" }), await ok(laptopC, "POST", "bots", { name: "Finch" })];
  const { path: picture } = await ok(laptopC, "POST", "attachments", PNG, { "content-type": "image/png" });
  const { path: file } = await ok(laptopC, "POST", "files?name=beds.txt", Buffer.from("beds"), { "content-type": "text/plain" });
  const avatar = await ok(laptopC, "POST", "attachments", PNG, { "content-type": "image/png" });
  write(laptopC, bot.id, "plan.txt", "dig");
  const chat: EveryChatField = {
    threadId: "chat-everything", title: "Everything", titleFromFirstMessage: true, createdAt: AT, updatedAt: AT + 7, lastThreadOrderAt: AT + 7, askedAt: AT + 6,
    openedBy: { botId: friend.id, name: "Finch", delegationId: "work-1", kind: "work", at: AT }, closedBy: { botId: friend.id, name: "Finch", at: AT + 9 }, archivedAt: AT + 10,
    pinned: true, pinnedMessageId: "m1", snoozedUntil: AT + 40 * 86_400_000, projectId: "garden", unread: true, lastReadMessageId: "m2", rewound: true, link: "https://example.com/beds", linkAuto: true,
    parent: { botId: friend.id, threadId: friend.threadId }, subagent: { status: "done" }, side: true, background: true, routineRunId: "run-1", outside: true, botApi: true, private: true, inbox: true,
    modelSelection: { ...bot.modelSelection, model: "chat-model" }, modelChosen: true, fallback: [{ instanceId: "claude", model: "backup-model" }], approvalMode: "ask", autoApprove: false, alwaysAllow: ["read_file"],
    surface: "cloud", surfaceSource: "user", cwd: join(laptopC.dataDir, "workspaces", bot.id, "inside"), usage: { input: 10, output: 4, cachedInput: 2, costUsd: 0.5, turns: 3, lastTurn: { input: 3, output: 1, costUsd: 0.1 } },
    compactIdle: false, setupRequest: { at: AT, by: "person-1" },
  };
  const record: EveryBotField = {
    name: "Kestrel", title: "Gardener", description: "Looks after the beds.", soul: "Always talk about tomatoes.", notifications: false, color: "teal", mascotExpression: "happy", mascotBody: null,
    look: "hat", takoBody: "tall", mascotFaceColor: "white", avatarUrl: `/api/attachments/${basename(avatar.path)}`, avatarCrop: "circle", avatarZoom: 1.5, avatarFocusX: 0.25, avatarFocusY: 0.75,
    unread: true, rewound: true, pinnedMessageId: "m1", modelSelection: bot.modelSelection, modelChosen: true, fallback: [{ instanceId: "claude", model: "backup-model" }], limitMode: "ask", helperModel: false, cacheKeepWarm: false,
    cloudBackend: "vps", autoStartVps: false, autoApprove: false, approvalMode: "ask", alwaysAllow: ["read_file"], approvePeerComms: true, peers: [friend.id], speakReplies: true, replyStyle: "conversational", voice: "voice-1", voiceNotes: false,
    xResearch: true, suggestions: false, memoryEnabled: true, memoryUpkeep: false, parkDirectMessages: true, pinned: true, hidden: false, sidebarHidden: true, section: "Birds", chiefOfStaff: false,
    createdBy: "sam@example.com", reportsTo: "alex@example.com", visibility: "admins", access: { everyone: "view", people: {} } as unknown as NonNullable<BotRecord["access"]>, onlyPeopleAdded: true,
    composio: true, connectorTools: { gmail: { tools: ["GMAIL_FETCH"] } }, connectorScopes: { apps: { gmail: "read" } }, outbound: { policy: "ask", dailyCap: 7 }, browser: false, recordBrowserSteps: true, readsOtherChats: false,
    mcpServers: ["garden"], toolScope: { deny: ["native:shell"] } as BotRecord["toolScope"] & object, playbooks: [{ key: "beds", name: "Beds", summary: "How to dig", triggers: ["dig"], instructions: "Dig." }],
    installedPackage: { id: "garden", name: "Garden", release: "1.0.0", requiredApps: [], source: "file", installId: "install-1", agentKey: "kestrel" }, packageBase: { name: { r: "a", w: "b" } }, assignedSkills: ["digging"],
    projects: [{ id: "garden", name: "Garden", emoji: "🌱" }], welcomed: true as never, createdAt: AT, mainThreadChoice: bot.threadId,
  };
  const chats: TaskRecord[] = [
    { threadId: "chat-empty", title: "Future work", createdAt: AT + 3, updatedAt: AT + 3, unread: false, resumeCursors: {} },
    { ...chat, resumeCursors: {} },
    { threadId: "chat-untitled", title: "", createdAt: AT + 1, updatedAt: AT + 1, unread: false, resumeCursors: {} },
  ];

  await ok(laptopC, "PATCH", "config", { features: { skillsLibrary: true } });
  await ok(laptopC, "POST", "skills-library", { text: "---\nname: digging\ndescription: How to dig.\n---\n\n# Digging\n\nDig.\n" });
  await ok(laptopC, "PATCH", "skills-library/digging", { enabled: true });
  await laptopC.stop();
  writeFileSync(join(laptopC.dataDir, "bots.json"), JSON.stringify(botsOnDisk(laptopC).map((one) => one.id === bot.id ? { ...one, ...record, threadId: "chat-everything", tasks: [chats[0]!, ...one.tasks!.map((task) => ({ ...task, title: "First chat" })), chats[1]!, chats[2]!] } : one)));
  const db = new DatabaseSync(join(laptopC.dataDir, "messages.db"));
  for (const row of messagesWithEverything(picture, file, friend.id))
    db.prepare("INSERT INTO messages (thread_id, id, at, role, kind, text, json) VALUES (?, ?, ?, ?, ?, ?, ?)").run("chat-everything", row.id, row.at, row.role, row.kind, row.text ?? null, JSON.stringify(row));
  db.prepare("INSERT INTO thread_state (thread_id, active_leaf_id) VALUES (?, ?)").run("chat-everything", "m6");
  db.close();
  await laptopC.start();
  await ok(laptopC, "PATCH", `bots/${bot.id}`, { title: "Head gardener" });
  await expect.poll(() => onDisk(laptopC, bot.id)?.record.title, POLL).toBe("Head gardener");

  const before = whole(laptopC, bot.id)!;
  expect(Object.keys(record).filter((name) => !(name in before.bot))).toEqual(["avatarUrl"]);
  expect(Object.keys(chat).filter((name) => !(name in before.chats.find((one) => one.threadId === "chat-everything")!))).toEqual([]);
  expect(before.chats.map((one) => one.title)).toEqual(["Future work", "First chat", "Everything", ""]);
  const shown = { bot: await botOn(laptopC, bot.id), messages: await messagesOn(laptopC, "chat-everything") };

  await moved(bot.id, laptopC, desktopF);
  await expect.poll(() => whole(desktopF, bot.id), { timeout: 5_000 }).toEqual(before);
  expect(readFileSync(join(desktopF.dataDir, "attachments", basename(picture))).equals(PNG)).toBe(true);
  expect(readFileSync(join(desktopF.dataDir, "attachments", basename(file)), "utf8")).toBe("beds");
  expect(await botOn(laptopC, bot.id)).toBeUndefined();

  await moved(bot.id, desktopF, laptopC);
  await expect.poll(() => whole(laptopC, bot.id), { timeout: 5_000 }).toEqual(before);
  expect(await messagesOn(laptopC, "chat-everything")).toEqual(shown.messages);
  expect((await botOn(laptopC, bot.id)).tasks).toEqual(shown.bot.tasks);
}, 240_000);

it.skipIf(process.platform === "win32")("arrives as it is at the hand-over, whatever was changed after the first copy", async () => {
  const { bot } = await ok(laptopC, "POST", "bots", { name: "Wren" });
  for (const path of ["remove-me.txt", "old name.txt", "was-a-folder/inside.txt", "was-a-file", "kept.txt"]) write(laptopC, bot.id, path, path);
  const left = folderOf(laptopC, bot.id);
  const copied = heldAtFirst("bot-move-chats");
  await startMove(bot.id, laptopC, desktopF);
  await copied.reached();
  rmSync(join(left, "remove-me.txt"));
  renameSync(join(left, "old name.txt"), join(left, "new name.txt"));
  rmSync(join(left, "was-a-folder"), { recursive: true });
  writeFileSync(join(left, "was-a-folder"), "a file now");
  rmSync(join(left, "was-a-file"));
  write(laptopC, bot.id, "was-a-file/inside.txt", "a folder now");
  copied.letThrough();
  await expect.poll(() => moveState(laptopC, bot.id), POLL).toBe("moved");
  const there = (path: string) => { try { return readFileSync(folderOf(desktopF, bot.id, path), "utf8"); } catch (error) { return (error as NodeJS.ErrnoException).code; } };
  expect(Object.fromEntries(["remove-me.txt", "old name.txt", "new name.txt", "was-a-folder", "was-a-file/inside.txt", "kept.txt"].map((path) => [path, there(path)]))).toEqual({
    "remove-me.txt": "ENOENT", "old name.txt": "ENOENT", "new name.txt": "old name.txt", "was-a-folder": "a file now", "was-a-file/inside.txt": "a folder now", "kept.txt": "kept.txt",
  });
}, 240_000);

it("brings a file along that was attached before the move and sent after it, and sends nothing while its device is away", async () => {
  const { bot } = await ok(laptopC, "POST", "bots", { name: "Siskin" });
  await expect.poll(async () => ((await ok(serverA, "GET", "bots?messages=0")).bots as any[]).some((one) => one.id === bot.id), POLL).toBe(true);
  const upload = async (name: string) => (await ok(serverA, "POST", `files?name=${name}&threadId=${bot.threadId}`, Buffer.from(`${name} text`), { "content-type": "text/plain" })).path as string;
  const [memo, later] = [await upload("memo.txt"), await upload("later.txt")];
  await moved(bot.id, laptopC, desktopF);
  await expect.poll(async () => (await api(serverA, "GET", `threads/${bot.threadId}/messages?limit=1`)).status, POLL).toBe(200);
  const send = (text: string) => api(serverA, "POST", `bots/${bot.id}/messages`, { text });
  const attached = (path: string, name: string) => `Read it.\n\n<attached-file path="${path}" name="${name}" />`;

  expect((await send(attached(memo, "memo.txt"))).status).toBe(202);
  const sent = async () => (await messagesOn(desktopF, bot.threadId)).filter((message) => message.role === "user").map((message) => message.text as string);
  await expect.poll(async () => (await sent()).length, POLL).toBe(1);
  const opened = /path="([^"]+)"/u.exec((await sent())[0]!)![1]!;
  expect(opened.startsWith(join(desktopF.dataDir, "attachments"))).toBe(true);
  expect(readFileSync(opened, "utf8")).toBe("memo.txt text");

  await laptopC.stop();
  const refused = await send(attached(later, "later.txt"));
  expect(refused).toMatchObject({ status: 409, body: { error: "later.txt is on laptop-c, which isn't answering. Nothing was sent." } });
  expect(await sent()).toHaveLength(1);
  await laptopC.start();
  expect((await send(attached(later, "later.txt"))).status).toBe(202);
  await expect.poll(async () => (await sent()).length, POLL).toBe(2);

  writeFileSync(join(laptopC.dataDir, "private.txt"), "a private line");
  mkdirSync(join(laptopC.dataDir, "elsewhere", "attachments"), { recursive: true });
  writeFileSync(join(laptopC.dataDir, "elsewhere", "attachments", "private.txt"), "a private line");
  await send(attached(join(laptopC.dataDir, "private.txt"), "private.txt"));
  expect((await send(attached(join(laptopC.dataDir, "elsewhere", "attachments", "private.txt"), "private.txt"))).status).toBe(409);
  expect(linked.wires[0]!.passed.filter(({ path }) => path?.includes("private.txt")).map(({ path }) => path)).toEqual(["/api/cloud-send/chats/attachment/private.txt"]);
  expect((await sent()).join("\n")).not.toContain("a private line");
}, 240_000);
