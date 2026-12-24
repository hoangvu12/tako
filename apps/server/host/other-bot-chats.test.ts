import { expect, it } from "vite-plus/test";

import type { LinkRoute } from "../device-link/route.ts";
import { botsWithSkills } from "../testing/app-skills.ts";
import { createOtherBotChats } from "./other-bot-chats.ts";
import { createPastChats } from "./past-chats-host.ts";

const { store, newBot } = botsWithSkills();
const HOME = { id: "home", name: "home", online: true, self: false, alwaysOn: true };
const LAPTOP = { id: "laptop", name: "laptop", online: true, self: false, alwaysOn: false };

const archivist = newBot({ name: "Archivist" });
const guestThread = store.createTask(archivist.id, "A guest's chat", false)!.threadId;
const own = store.appendMessage(archivist.threadId, { role: "user", kind: "text", text: "The parcel code is 8842." });
const guests = store.appendMessage(guestThread, { role: "user", kind: "text", text: "The parcel code I was given is 5519." });

const served = new Map<string, (input: unknown) => unknown>();
const device = (self: typeof HOME, other: typeof HOME, holdsTheBot: boolean) => createOtherBotChats({
  link: {
    id: self.id, name: self.name, devices: () => [other],
    handle: (route: LinkRoute<never, never>, answer: unknown) => { if (holdsTheBot) served.set(route.name, answer as (input: unknown) => unknown); },
    call: async (_deviceId: string, route: LinkRoute<never, never>, input: unknown) => served.get(route.name)!(input),
  } as unknown as Parameters<typeof createOtherBotChats>[0]["link"],
  bot: (id) => (holdsTheBot ? store.bot(id) ?? undefined : undefined),
  recallThreads: () => [archivist.threadId, guestThread],
  guestDriven: (threadId) => threadId === guestThread,
  store, pastChats: createPastChats({ store }),
});
const onItsDevice = device(LAPTOP, HOME, true), onAnotherDevice = device(HOME, LAPTOP, false);

it.each([["on the same device", onItsDevice], ["on another device", onAnotherDevice]] as const)("a bot %s reads the bot's own chats, and never one a cloud guest drove", async (_where, ask) => {
  const target = { id: archivist.id, name: archivist.name, owner: LAPTOP.id };
  const said = async (recall: Parameters<typeof ask>[1]) => JSON.stringify((await ask(target, recall)).body);

  for (const recall of [{ kind: "messages", q: "parcel code", limit: 20 }, { kind: "messages", q: "", limit: 20 }, { kind: "chats", q: "" }, { kind: "chats", q: "parcel code" }] as const) {
    const found = await said(recall);
    expect(found).toContain(archivist.threadId);
    expect(found).not.toContain(guestThread);
    expect(found).not.toContain("5519");
  }
  expect(await said({ kind: "message", threadId: archivist.threadId, messageId: own.id })).toContain("8842");
  expect((await ask(target, { kind: "message", threadId: guestThread, messageId: guests.id })).status).toBe(404);
  expect(await said({ kind: "page", threadId: archivist.threadId, params: "" })).toContain("8842");
  expect((await ask(target, { kind: "page", threadId: guestThread, params: "" })).status).toBe(404);
});
