import { basename } from "node:path";
import { expect, it } from "vite-plus/test";

import type { ForwardedPart } from "../../../packages/shared/forwarded.ts";
import type { Message } from "../store.ts";
import { readyToForward, type ForwardSource } from "./prepare.ts";

const passedOn = (message: Partial<Message>, part: ForwardedPart) => {
  const whole = { id: "m1", at: 1, role: "bot", kind: "text", ...message } as Message;
  return readyToForward({ message: whole, messages: [whole], bot: { id: "nova", name: "Nova", color: "orange" }, roots: [], docs: {} as ForwardSource["docs"], document: () => null }, part);
};

it("passes on one link by itself, also one that stands on a card", async () => {
  const url = "https://slowgarden.example/deep";
  expect(await passedOn({ role: "user", text: `Look at ${url} and https://beds.example/oak` }, { url })).toEqual({ forwarded: { from: { botId: "nova", name: "Nova", color: "orange" }, by: "person", text: url }, attachments: [] });
  expect(await passedOn({ kind: "widget", cards: { kind: "links", links: [{ url }] } as unknown as Message["cards"] }, { url })).toMatchObject({ forwarded: { text: url } });
  await expect(passedOn({ role: "user", text: "Look at https://beds.example/oak" }, { url })).rejects.toMatchObject({ status: 404 });
});

it("passes on a picture that was made for a bot's reply", async () => {
  const path = "/api/attachments/0a1b.png";
  const { attachments } = await passedOn({ text: `Your bed:\n\n![](${path})` }, { path });
  expect(attachments).toHaveLength(1);
  expect(basename(/path="([^"]+)"/.exec(attachments[0]!)![1]!)).toBe("0a1b.png");
  await expect(passedOn({ text: "No picture here." }, { path })).rejects.toMatchObject({ status: 404 });
});
