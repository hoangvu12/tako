import { describe, expect, it } from "vite-plus/test";
import { splitReplyBlocks } from "./formatted-reply.ts";

describe("splitReplyBlocks", () => {
  const table = "| Sender | Emails |\n|---|---:|\n| Acme | 4 |\n| Priya | 2 |";

  it("keeps a reply with no table as one prose block", () => {
    expect(splitReplyBlocks("Hello\n\n- one\n- two")).toEqual([{ kind: "prose", text: "Hello\n\n- one\n- two", start: 0 }]);
  });

  it("lifts each table out between the prose around it, with the heading above it kept in the prose", () => {
    const text = `Here is the summary.\n\n## By sender\n${table}\n\nWant me to reply?`;
    expect(splitReplyBlocks(text)).toEqual([
      { kind: "prose", text: "Here is the summary.\n\n## By sender", start: 0 },
      { kind: "table", text: table, start: text.indexOf(table) },
      { kind: "prose", text: "Want me to reply?", start: text.indexOf("Want") },
    ]);
  });

  it("returns a reply that is only a table as one table block, and splits two tables apart", () => {
    expect(splitReplyBlocks(table)).toEqual([{ kind: "table", text: table, start: 0 }]);
    expect(splitReplyBlocks(`${table}\n\n${table}`).map((block) => block.kind)).toEqual(["table", "table"]);
  });

  it("never counts pipes inside a code fence, and needs a delimiter row under the first line", () => {
    const fenced = "```md\n| a | b |\n|---|---|\n```";
    expect(splitReplyBlocks(fenced)).toEqual([{ kind: "prose", text: fenced, start: 0 }]);
    expect(splitReplyBlocks("| just | pipes |\nno delimiter")).toEqual([{ kind: "prose", text: "| just | pipes |\nno delimiter", start: 0 }]);
  });

  it("gives each block as the reply's own text at its place in the reply, Windows line ends included", () => {
    const text = "\r\n![first](/workspace/a.png)\r\n\r\n| a | b |\r\n|---|---|\r\n| 1 | 2 |\r\n\r\n\r\n![second](/workspace/b.png)\r\n";
    const blocks = splitReplyBlocks(text);
    expect(blocks.map((block) => block.kind)).toEqual(["prose", "table", "prose"]);
    for (const block of blocks) expect(text.slice(block.start, block.start + block.text.length)).toBe(block.text);
    expect(blocks.map((block) => block.text)).toEqual(["![first](/workspace/a.png)", "| a | b |\r\n|---|---|\r\n| 1 | 2 |", "![second](/workspace/b.png)"]);
  });
});

describe("a pull request in a reply", () => {
  const link = "https://github.com/birch/tide-times/pull/118";
  const named = `[Show low tide times](${link})`;
  const cards = new Set(["birch/tide-times#118", "birch/harbour#7"]);
  const parts = (text: string) => splitReplyBlocks(text, cards).map((block) => block.kind === "pull" ? `card ${block.pull.repo}#${block.pull.number}` : `${block.kind} ${block.text}`);

  it("stands on its own between the words above and below it", () => {
    expect(parts(`${named}\n\nIt went in on Friday.\n\nNothing else changed.`)).toEqual(["card tide-times#118", "prose It went in on Friday.\n\nNothing else changed."]);
    expect(parts(`Here it is:\n${link}\nWant the next one?`)).toEqual(["prose Here it is:", "card tide-times#118", "prose Want the next one?"]);
    expect(parts(`${named}\n\nand the harbour one:\n\nhttps://github.com/birch/harbour/pull/7`)).toEqual(["card tide-times#118", "prose and the harbour one:", "card harbour#7"]);
    expect(parts(`| a | b |\n|---|---|\n| 1 | 2 |\n\n${link}`).map((part) => part.split(" ")[0])).toEqual(["table", "card"]);
  });

  it.each([link, `<${link}>`, named, `**${named}**`, `## ${named}`, `${named}\n---`, `${link}\r`])("is a card when it is all there is on its line: %j", (line) => {
    expect(parts(`Done.\n\n${line}\n\nAnything else?`)).toEqual(["prose Done.", "card tide-times#118", "prose Anything else?"]);
  });

  it.each([
    `See ${named} for the rest.`, `${link}.`, `- ${link}\n- another`, `- the fix\n${link}`, `- the fix\n\n  ${link}`, `> ${link}`, `> the fix\n${link}`, `1. ${named}`,
    `${link}\nhttps://github.com/birch/harbour/pull/7`, `${named}\nhttps://example.com/notes`, `\`\`\`\n${link}\n\`\`\``, `    ${link}`, `| Pull request |\n|---|\n| ${link} |`,
    "https://github.com/birch/tide-times/issues/118",
  ])("stays a small link in %j", (text) => {
    expect(parts(text).filter((part) => part.startsWith("card"))).toEqual([]);
  });

  it("leaves a reply whole when that pull request has no card, and keeps every part's place in it", () => {
    const words = `Two of them.\n\n${named}\n\nhttps://github.com/birch/private/pull/9\n\nThat is all.`;
    expect(splitReplyBlocks(words)).toEqual([{ kind: "prose", text: words, start: 0 }]);
    const text = `| a | b |\n|---|---|\n| 1 | 2 |\n\n${words}`;
    const blocks = splitReplyBlocks(text, cards);
    expect(blocks.map((block) => block.kind)).toEqual(["table", "prose", "pull", "prose"]);
    for (const block of blocks) expect(text.slice(block.start, block.start + block.text.length)).toBe(block.text);
  });
});
