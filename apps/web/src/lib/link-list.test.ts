import { expect, it } from "vite-plus/test";
import { splitConversationalReply } from "../../../../packages/shared/reply-style";
import { cutCards, splitReplyBlocks } from "./formatted-reply";

const DESK = "[Harbor desk](https://shop.example/desk)", LAMP = "[Reading lamp](https://lamps.example/reading)";
const shown = (text: string) => splitReplyBlocks(text).map((block) => block.kind === "links"
  ? block.links.map(({ url, written, note }) => [written!.title, new URL(url).hostname, written!.price, note].filter(Boolean).join(" | "))
  : block.text);

it("takes a list of links out of the words around it", () => {
  expect(shown(`Two that fit:\n\n- ${DESK}, $329.99, a wide top\n- ${LAMP}\n\nWant me to order one?`)).toEqual([
    "Two that fit:", ["Harbor desk | shop.example | $329.99 | a wide top", "Reading lamp | lamps.example"], "Want me to order one?",
  ]);
  expect(shown(`Two that fit:\n- ${DESK}\n\n- ${LAMP}\r\n`)).toEqual(["Two that fit:", ["Harbor desk | shop.example", "Reading lamp | lamps.example"]]);
});

it.each([
  [`${DESK}, $1,299.00, ships today`, "$1,299.00 | ships today"],
  [`${DESK}, 25,60 €, in stock`, "25,60 € | in stock"],
  [`${DESK}: 1.299 kr`, "1.299 kr"],
  [`${DESK} - $9/month - cancel any time`, "$9/month | cancel any time"],
  [`**${DESK}** – the *widest* of them`, "the widest of them"],
  [`${DESK}, about $300, a wide top`, "about $300, a wide top"],
  [`${DESK}, $12,329.99/month, with a lamp`, "$12,329.99/month, with a lamp"],
  [`${DESK}, 1,200 reviews`, "1,200 reviews"],
])("reads the price and the note of %j as the bot wrote them", (item, rest) => {
  expect(shown(`- ${item}\n- ${LAMP}`)).toEqual([[`Harbor desk | shop.example | ${rest}`, "Reading lamp | lamps.example"]]);
});

it.each([
  ["an item without a link", `- ${DESK}\n- a chair\n- ${LAMP}`],
  ["an item that starts with words", `- Best: ${DESK}\n- ${LAMP}`],
  ["a second link in an item", `- ${DESK}, or ${LAMP}\n- ${LAMP}`],
  ["a long explanation", `- ${DESK}, ${"because it is wide and quiet ".repeat(4)}\n- ${LAMP}`],
  ["a name too long for a card", `- [${"A very long name ".repeat(5)}](https://shop.example/desk)\n- ${LAMP}`],
  ["words under an item", `- ${DESK}\n  It is wide.\n- ${LAMP}`],
  ["words right after the list", `- ${DESK}\n- ${LAMP}\nWant one?`],
  ["a list inside a list", `- Desks\n  - ${DESK}\n  - ${LAMP}`],
  ["a numbered list", `1. ${DESK}\n2. ${LAMP}`],
  ["a quoted list", `> - ${DESK}\n> - ${LAMP}`],
  ["code with a backslash", `- ${DESK}, in \`C:\\\\Desks\`\n- ${LAMP}`],
  ["an address with a character code", `- [Desk](https://shop.example/?id=1&amp;color=blue)\n- ${LAMP}`],
  ["a list in code", `\`\`\`\n- ${DESK}\n- ${LAMP}\n\`\`\``],
  ["sources", `It is quiet.\n\n**Sources:**\n- ${DESK}\n- ${LAMP}`],
  ["a link that signs in", `- [Sign in](https://shop.example/login)\n- ${LAMP}`],
  ["a link that works once", `- [Join](https://shop.example/team?token=abc)\n- ${LAMP}`],
  ["an address that is not https", `- [Desk](http://shop.example/desk)\n- ${LAMP}`],
  ["a pull request", `- [The fix](https://github.com/birch/harbour/pull/7)\n- ${LAMP}`],
  ["formatting a card cannot show", `- ${DESK}, ![top](https://shop.example/top.png)\n- ${LAMP}`],
])("keeps %s as text", (_, text) => {
  expect(shown(text)).toEqual([text]);
});

it("keeps sources as text also when each paragraph is a bubble of its own", () => {
  const text = `It is quiet.\n\nSources:\n\n- ${DESK}\n- ${LAMP}`;
  expect(splitConversationalReply(text).flatMap((part) => cutCards(part, new Set(), text)).map(({ kind }) => kind)).toEqual(["prose", "prose", "prose"]);
});
