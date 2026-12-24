import { expect, it } from "vite-plus/test";
import type { AmbientMessage } from "../types";
import { newTalk, talkRows, rememberArrivals, type Sent, type Talk } from "./talk";

const said = (id: string, from: "you" | "bot", at: number, more: Partial<AmbientMessage> = {}): AmbientMessage => ({ id, from, at, text: id, ...more });
const sent = (id: string): Sent => ({ id, text: `asked ${id}`, icons: [`icon ${id}`], hasLostPicks: false, isSent: true, hasArrived: false, belowRowId: undefined });
const talk: Talk = { newestAtFirstSend: 2, sent: [sent("a"), sent("b")] };
const ids = (chat: AmbientMessage[], of = talk) => talkRows(chat, of).map(({ id }) => id);

it("lists only what was said since the bar opened, each sent message once, with its icons", () => {
  const before = [said("old question", "you", 1), said("old answer", "bot", 2)];
  expect(ids(before)).toEqual(["a", "b"]);
  expect(talkRows([...before, said("m1", "you", 3, { sendId: "a" }), said("m2", "bot", 4, { text: "Soup", written: "**Soup**" })], talk)).toMatchObject([
    { from: "you", id: "a", text: "asked a", icons: ["icon a"] },
    { from: "bot", id: "m2", text: "**Soup**", icons: [] },
    { from: "you", id: "b", text: "asked b", icons: ["icon b"] },
  ]);
});

it("never takes a message from another device for one sent here", () => {
  expect(talkRows([said("from the phone", "you", 3), said("m1", "you", 4, { sendId: "a" }), said("m2", "bot", 5)], talk)).toMatchObject([
    { id: "from the phone", text: "from the phone", icons: [] }, { id: "a", icons: ["icon a"] }, { id: "m2" }, { id: "b" },
  ]);
});

it("does not list a message as waiting again once the chat no longer reaches back to it", () => {
  const arrived = rememberArrivals(talk, [said("m1", "you", 3, { sendId: "a" })]);
  expect(ids([said("m40", "bot", 40)], arrived)).toEqual(["m40", "b"]);
});

it("starts after everything the chat holds, also when its messages did not come along", () => {
  const { newestAtFirstSend } = newTalk({ at: 9, chat: [] });
  expect(ids([said("old question", "you", 8), said("old answer", "bot", 9), said("answer", "bot", 10)], { newestAtFirstSend, sent: [] })).toEqual(["answer"]);
});

it("keeps the place of what could not be asked while the chat goes on", () => {
  const unasked: Talk = { newestAtFirstSend: 2, sent: [sent("a"), { ...sent("b"), isSent: false, hasLostPicks: true, belowRowId: "a" }, sent("c")] };
  expect(ids([], unasked)).toEqual(["a", "b", "c"]);
  expect(ids([said("m1", "you", 3, { sendId: "a" }), said("m2", "bot", 4), said("m3", "you", 5, { sendId: "c" }), said("m4", "bot", 6)], unasked)).toEqual(["a", "b", "m2", "c", "m4"]);
});
