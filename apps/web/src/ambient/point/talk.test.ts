import { expect, it } from "vite-plus/test";
import type { AmbientMessage } from "../types";
import { talkRows } from "./talk";

const said = (id: string, from: "you" | "bot", at: number, text = id, written?: string): AmbientMessage => ({ id, from, at, text, ...(written ? { written } : {}) });
const sent = (id: string) => ({ id, text: `asked ${id}`, icons: [`icon ${id}`] });

it("lists only what was said since the bar opened, each sent message once, with its icons", () => {
  const before = [said("old question", "you", 1), said("old answer", "bot", 2)];
  const talk = { newestAtFirstSend: 2, sent: [sent("a"), sent("b")] };
  expect(talkRows(before, talk).map(({ id }) => id)).toEqual(["a", "b"]);
  const chat = [...before, said("m1", "you", 3), said("m2", "bot", 4, "Soup", "**Soup**")];
  expect(talkRows(chat, talk)).toEqual([
    { from: "you", id: "a", text: "asked a", icons: ["icon a"] },
    { from: "bot", id: "m2", text: "**Soup**", icons: [] },
    { from: "you", id: "b", text: "asked b", icons: ["icon b"] },
  ]);
  expect(talkRows([...chat, said("m3", "you", 5), said("m4", "you", 6, "from the phone")], talk).map(({ id }) => id)).toEqual(["a", "m2", "b", "m4"]);
});
