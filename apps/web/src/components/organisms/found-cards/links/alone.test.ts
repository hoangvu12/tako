import { expect, it } from "vite-plus/test";
import { linkAlone } from "../../../../../../../packages/shared/lone-link";

const said = (text: string, more: object = {}) => linkAlone({ role: "bot", kind: "text", text, ...more });

it.each([
  ["https://shop.example/desk?size=l", "https://shop.example/desk?size=l"],
  ["  https://shop.example/desk\n", "https://shop.example/desk"],
  ["[The desk](https://shop.example/desk)", "https://shop.example/desk"],
  ["<https://shop.example/desk>", "https://shop.example/desk"],
])("takes %j as one link alone", (text, url) => {
  expect(said(text)).toBe(url);
});

it.each([
  ["Here it is: https://shop.example/desk"],
  ["https://shop.example/desk https://shop.example/chair"],
  ["https://shop.example/desk\nhttps://shop.example/chair"],
  ["http://shop.example/desk"],
  ["https://[shop"],
  ["https://github.com/someone/project/pull/12"],
  ["https://shop.example/reset-password?token=abc"],
  [""],
])("leaves %j as words", (text) => {
  expect(said(text)).toBeNull();
});

it("leaves a person's own link to the person's card, and a link with a picture or a quoted message as a bubble", () => {
  const text = "https://shop.example/desk";
  expect(said(text, { role: "user" })).toBeNull();
  expect(said(text, { attachments: [{ kind: "image", path: "/tmp/desk.png" }] })).toBeNull();
  expect(said(text, { replyToId: "m1" })).toBeNull();
});
