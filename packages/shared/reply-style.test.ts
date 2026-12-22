import { describe, expect, it } from "vite-plus/test";

import { isConversational, splitConversationalReply } from "./reply-style.ts";

const texts = (text: string) => splitConversationalReply(text).map((part) => part.text);

describe("splitConversationalReply", () => {
  it("gives each part as the reply's own text at its place in the reply", () => {
    const text = "Look:\n\n\n![a](/workspace/a.png)\n\n- one\n\n\n- two ![b](/workspace/b.png)\n\n```\nx\n\ny\n```";
    const parts = splitConversationalReply(text);
    expect(parts.map((part) => part.text)).toEqual(["Look:", "![a](/workspace/a.png)", "- one\n\n\n- two ![b](/workspace/b.png)", "```\nx\n\ny\n```"]);
    for (const part of parts) expect(text.slice(part.start, part.start + part.text.length)).toBe(part.text);
  });

  it("splits short paragraphs into separate messages", () => {
    expect(texts("Found it.\n\nThe file is in src.\n\n\nWant me to open it?")).toEqual([
      "Found it.",
      "The file is in src.",
      "Want me to open it?",
    ]);
  });

  it("keeps a single paragraph as one message", () => {
    expect(texts("Just one line\nand its second line")).toEqual(["Just one line\nand its second line"]);
  });

  it("never cuts a code fence that holds blank lines", () => {
    const code = "```ts\nconst a = 1;\n\nconst b = 2;\n```";
    expect(texts(`Here you go.\n\n${code}\n\nThat is it.`)).toEqual(["Here you go.", code, "That is it."]);
  });

  it("keeps a still streaming fence in the last part", () => {
    expect(texts("Done.\n\n```py\nx = 1\n\ny = 2")).toEqual(["Done.", "```py\nx = 1\n\ny = 2"]);
  });

  it("keeps the blocks of one loose list together", () => {
    expect(texts("Two options.\n\n- first\n\n- second\n\nPick one?")).toEqual([
      "Two options.",
      "- first\n\n- second",
      "Pick one?",
    ]);
  });

  it("keeps a run of pictures together, each at its place in the reply", () => {
    const text = "Here they are:\n\n![a](/workspace/a.png)\n\n![b](/workspace/b.png)\n\n\n![c](/workspace/c.png)\n![d](/workspace/d.png)\n\nWhich one?";
    const parts = splitConversationalReply(text);
    expect(parts.map((part) => part.text)).toEqual([
      "Here they are:",
      "![a](/workspace/a.png)\n\n![b](/workspace/b.png)\n\n\n![c](/workspace/c.png)\n![d](/workspace/d.png)",
      "Which one?",
    ]);
    for (const part of parts) expect(text.slice(part.start, part.start + part.text.length)).toBe(part.text);
  });

  it("keeps a run of linked pictures together", () => {
    const text = "Two links:\n\n[![a](/workspace/a.png)](https://example.org/a)\n\n[![b](/workspace/b.png)](https://example.org/b)\n\nDone.";
    expect(texts(text)).toEqual(["Two links:", "[![a](/workspace/a.png)](https://example.org/a)\n\n[![b](/workspace/b.png)](https://example.org/b)", "Done."]);
  });

  it("keeps the indentation of an indented code block", () => {
    expect(texts("Run this:\n\n    npm test\n\nDone?")).toEqual(["Run this:", "    npm test", "Done?"]);
  });

  it("returns nothing for blank text", () => {
    expect(texts("  \n\n ")).toEqual([]);
  });
});

describe("isConversational", () => {
  it("is false for an absent or default style", () => {
    expect(isConversational(undefined)).toBe(false);
    expect(isConversational("default")).toBe(false);
    expect(isConversational("conversational")).toBe(true);
  });
});
