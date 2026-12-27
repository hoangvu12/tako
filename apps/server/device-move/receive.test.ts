import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { Store, type Message } from "../store.ts";
import { chatsThatDiffer, chatsToCarry, placeTranscriptIfWhole } from "./chats.ts";
import { moveAbandon, moveBegin, moveChats, movePart } from "./link-routes.ts";
import { createDeviceMoveReceiver, type ReceiveDeps } from "./receive.ts";

const WINDOWS = "C:\\Users\\someone\\.tako";
const LINUX = "/home/someone/.tako";
const BOT = "bot-kestrel";
const HERE = { id: "here", name: "Here" };

function thisDevice(store: Store) {
  const handlers = new Map<unknown, (input: unknown, caller: { id: string }) => Promise<unknown>>();
  createDeviceMoveReceiver({
    dataDir: DATA_DIR, store,
    link: { id: HERE.id, devices: () => [{ ...HERE, self: true, online: true }], handle: (route: unknown, handler: never) => { handlers.set(route, handler); } },
    movedOut: { get: () => undefined }, stopUsing: async () => {},
  } as unknown as ReceiveDeps);
  const ask = (route: unknown, input: object): Promise<any> => handlers.get(route)!({ bot: BOT, ...input }, { id: "old-device" });
  return {
    begin: () => ask(moveBegin, {}),
    stage: (upload: string, value: unknown) => ask(movePart, { upload, offset: 0, data: Buffer.from(JSON.stringify(value)).toString("base64") }),
    chats: (sent?: Array<{ threadId: string; upload: string }>) => ask(moveChats, { chats: "list", sent }),
    abandon: () => ask(moveAbandon, {}),
  };
}

async function chatFrom(dataDir: string, line: Partial<Message>, { cwd, spoiled = (rows) => rows }: { cwd?: string; spoiled?: (rows: Message[]) => Message[] } = {}) {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const device = thisDevice(store);
  await device.begin();
  store.arriving.set(BOT, { team: HERE, state: "moving", at: 1 });
  const bot = store.createBot({ name: "Kestrel" }, { id: BOT });
  const rows = [{ id: "m0", at: 1, parentId: null, role: "user", kind: "text", text: "See this.", ...line }] as Message[];
  await device.stage("list", await chatsToCarry({ messagesFor: () => rows, activeLeaf: () => "m0" }, { ...bot, tasks: bot.tasks!.map((chat) => ({ ...chat, cwd })) }, dataDir));
  expect(await device.chats()).toEqual({ differ: [bot.threadId], attachments: [] });
  await device.stage("rows", spoiled(rows));
  const answer = await device.chats([{ threadId: bot.threadId, upload: "rows" }]);
  const [arrived] = store.messagesFor(bot.threadId);
  const folder = store.taskByThread(BOT, bot.threadId)!.cwd;
  await device.abandon();
  return { answer, arrived, folder, threadId: bot.threadId };
}

const arrivedPath = join(DATA_DIR, "attachments", "leaf.png");
const picture = (path: string): Partial<Message> => ({ attachments: [{ kind: "image", path, mime: "image/png", name: "leaf.png" }] });
const pictureTag = (path: string) => `See this.\n\n<attached-image path="${path}" name="leaf.png" />`;
const fileTag = (path: string) => `See this.\n\n<attached-file path="${path}" name="leaf.png" />`;

it.each([
  ["a Windows folder", WINDOWS, `${WINDOWS}\\attachments\\leaf.png`],
  ["a Windows folder, spelled with forward slashes", WINDOWS, "C:/Users/someone/.tako/attachments/leaf.png"],
  ["a Windows folder, spelled in lower case", WINDOWS, "c:\\users\\someone\\.tako\\attachments\\leaf.png"],
  ["a Linux folder", LINUX, `${LINUX}/attachments/leaf.png`],
  ["a Linux folder, though the chat already names this device's folder", LINUX, arrivedPath],
])("takes in a chat with a picture or a file from %s, and names it where it is here", async (_from, dataDir, path) => {
  const attached = await chatFrom(dataDir, picture(path));
  expect(attached.answer).toEqual({ differ: [], attachments: [] });
  expect(attached.arrived).toMatchObject(picture(arrivedPath));
  for (const tag of [pictureTag, fileTag]) {
    const { answer, arrived } = await chatFrom(dataDir, { text: tag(path) });
    expect(answer).toEqual({ differ: [], attachments: [] });
    expect(arrived!.text).toBe(tag(arrivedPath));
  }
});

it("takes in a chat with a picture from a Linux folder on a Windows computer", async () => {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const bot = store.createBot({ name: "Kestrel" }, { id: BOT });
  const rows = [{ id: "m0", at: 1, parentId: null, role: "user", kind: "text", text: "See this.", ...picture(`${LINUX}/attachments/leaf.png`) }] as Message[];
  const carried = await chatsToCarry({ messagesFor: () => rows, activeLeaf: () => "m0" }, bot, LINUX);
  expect(chatsThatDiffer(store, carried)).toEqual([bot.threadId]);
  expect(placeTranscriptIfWhole(store, BOT, WINDOWS, carried, bot.threadId, structuredClone(rows))).toBe(true);
  const [arrived] = store.messagesFor(bot.threadId);
  store.deleteBot(BOT);
  expect(JSON.parse(JSON.stringify(arrived).replaceAll("/attachments/", "\\\\attachments\\\\"))).toMatchObject(picture(`${WINDOWS}\\attachments\\leaf.png`));
});

it("asks again for a chat that did not arrive as it was sent", async () => {
  const { answer, threadId } = await chatFrom(WINDOWS, { text: "Water the beds." }, { spoiled: (rows) => rows.map((row) => ({ ...row, text: "Water the" })) });
  expect(answer).toEqual({ differ: [threadId], attachments: [] });
});

it.each([
  ["a Windows folder", WINDOWS, `${WINDOWS}\\workspaces\\garden`],
  ["a Windows folder, spelled with forward slashes and in lower case", WINDOWS, "c:/users/someone/.tako/workspaces/garden"],
  ["a Linux folder", LINUX, `${LINUX}/workspaces/garden`],
])("keeps the working folder a chat has inside %s of Tako", async (_from, dataDir, cwd) => {
  expect((await chatFrom(dataDir, {}, { cwd })).folder).toBe(join(DATA_DIR, "workspaces", "garden"));
});

it.each([
  ["on Windows, outside Tako's own folder", WINDOWS, `${WINDOWS}-old\\garden`],
  ["on Linux, outside Tako's own folder", LINUX, `${LINUX}-old/garden`],
  ["on Windows that is a helper's own copy of the code", WINDOWS, `${WINDOWS}\\worktrees\\garden\\tako-0a1b2c3d`],
  ["on Linux that is a helper's own copy of the code", LINUX, `${LINUX}/worktrees/garden/tako-0a1b2c3d`],
])("leaves out a working folder %s", async (_where, dataDir, cwd) => {
  expect((await chatFrom(dataDir, {}, { cwd })).folder).toBeUndefined();
});
