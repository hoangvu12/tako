import { describe, expect, it } from "vite-plus/test";

import { agentBrowserTypeInLines, linesToType, runAgentBrowserTypeInLines } from "./line-break-typing.ts";

const BRIEF = "VERSINE Creator Brief\nhttps://versine.com/\n\nWHAT IT IS\r\nVenmo for agents.";

describe("linesToType", () => {
  it("splits at every kind of line break and keeps empty lines", () => {
    expect(linesToType(BRIEF)).toEqual(["VERSINE Creator Brief", "https://versine.com/", "", "WHAT IT IS", "Venmo for agents."]);
    expect(linesToType("a\rb")).toEqual(["a", "b"]);
  });

  it("leaves a single line, and a line break only at the end, as they came", () => {
    expect(linesToType("hello")).toBeNull();
    expect(linesToType("hello\n")).toBeNull();
    expect(linesToType("a\nb\n")).toEqual(["a", "b\n"]);
  });
});

describe("agent_browser_type with line breaks", () => {
  it("types each line into the same field with Shift+Enter between, clearing only before the first", () => {
    expect(agentBrowserTypeInLines("agent_browser_type", { selector: "@e4", clear: true, text: "Hi\n\nthere" })?.calls).toEqual([
      { name: "agent_browser_type", arguments: { selector: "@e4", clear: true, text: "Hi" }, line: 0 },
      { name: "agent_browser_press", arguments: { key: "Shift+Enter" }, line: 1 },
      { name: "agent_browser_press", arguments: { key: "Shift+Enter" }, line: 2 },
      { name: "agent_browser_type", arguments: { selector: "@e4", text: "there" }, line: 2 },
    ]);
    expect(agentBrowserTypeInLines("agent_browser_type", { selector: "@e4", clear: true, text: "\nhello" })?.calls).toEqual([
      { name: "agent_browser_type", arguments: { selector: "@e4", clear: true, text: "" }, line: 0 },
      { name: "agent_browser_press", arguments: { key: "Shift+Enter" }, line: 1 },
      { name: "agent_browser_type", arguments: { selector: "@e4", text: "hello" }, line: 1 },
    ]);
    expect(agentBrowserTypeInLines("agent_browser_type", { selector: "@e4", text: "one line\n" })).toBeNull();
    expect(agentBrowserTypeInLines("agent_browser_fill", { selector: "@e4", text: "a\nb" })).toBeNull();
  });

  it("answers as one call, and on a failure says how many lines went in", async () => {
    const planned = agentBrowserTypeInLines("agent_browser_type", { selector: "@e4", text: "a\nb\nc" })!;
    const ok = await runAgentBrowserTypeInLines(planned, async () => ({ content: [{ type: "text", text: "done" }] }));
    expect(ok).toMatchObject({ content: [{ text: expect.stringMatching(/^Typed 3 lines as one draft, each line break as Shift\+Enter\. Nothing was sent/) }, { text: "done" }] });
    const seen: string[] = [];
    const failed = await runAgentBrowserTypeInLines(planned, async (step) => {
      seen.push(step.name);
      return step.name === "agent_browser_type" && step.arguments.text === "c" ? { isError: true, content: [{ type: "text", text: "detached" }] } : { content: [] };
    });
    expect(seen).toEqual(["agent_browser_type", "agent_browser_press", "agent_browser_type", "agent_browser_press", "agent_browser_type"]);
    expect(failed).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/^Only 2 of 3 lines went in/) }, { text: "detached" }] });
  });
});
