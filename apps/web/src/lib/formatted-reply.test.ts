import { describe, expect, it } from "vite-plus/test";
import { splitReplyBlocks } from "./formatted-reply";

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
