import { describe, expect, it } from "vite-plus/test";

import type { Message } from "../store.ts";
import { callHistory, callInstructions, spokenHangUp } from "./opening.ts";

const line = (role: "user" | "bot", text?: string, kind: Message["kind"] = "text"): Pick<Message, "role" | "kind" | "text"> => ({ role, kind, text });

describe("what the voice knows of the chat", () => {
  it("keeps the newest messages inside the budget", () => {
    const history = callHistory(Array.from({ length: 30 }, (_, index) => line(index % 2 ? "bot" : "user", `message ${index} ${"x".repeat(900)}`)));
    expect(history.length).toBeLessThanOrEqual(8);
    expect(history.at(-1)?.text.startsWith("message 29")).toBe(true);
    expect(history.reduce((sum, { text }) => sum + text.length, 0)).toBeLessThanOrEqual(6_000);
    for (const { text } of history) expect(text.length).toBeLessThanOrEqual(600);
  });

  it("takes the chat's words, and never a finished call's row, a step, a card or an empty line", () => {
    expect(callHistory([
      line("user", "what is six times seven"), line("bot", undefined, "activity"), line("bot", "Six times seven is 42."),
      line("bot", "Call with Ada · 0:42", "call"), line("bot", "Approve?", "options"), line("user"),
    ])).toEqual([{ who: "person", text: "what is six times seven" }, { who: "bot", text: "Six times seven is 42." }]);
  });
});

describe("what the voice is told it is", () => {
  it("is the bot itself, from its own profile on one line", () => {
    expect(callInstructions({ name: "  Rigel\n", title: "QA", description: "Line one\nline two" }).split("\n")[0])
      .toBe("You are Rigel, QA, an AI agent that runs in Tako on the user's own computer. Line one line two");
  });

  it("never speaks of anyone else doing the work, and never asks whether it may look", () => {
    const text = callInstructions({ name: "Ada", title: "Chief Financial Officer" });
    expect(text).toContain("Never mention a backend, delegation, a voice layer, or another system or model doing the work");
    expect(text).toContain("Never ask the user whether you may look something up or check something");
    expect(text).toContain("Never answer it yourself.");
  });
});

describe("spokenHangUp", () => {
  it("accepts only a whole, clear request to end the call", () => {
    for (const text of ["hang up", "Hang up.", "please hang up", "you can hang up now", "okay, bye, hang up", "thanks, you can end the call now",
      "end the call", "End call please", "can you hang up?", "go ahead and end this call", "let's end the call. Bye!", "um, hang up the call", "that\u2019s all, let\u2019s end the call"]) {
      expect(spokenHangUp(text), text).toBe(true);
    }
    for (const text of ["", "bye", "goodbye", "thanks", "don't hang up", "please don't end the call", "no, hang up", "how do I end the call?",
      "hang up the poster", "hang up on him", "end the call with Sam", "what's the weather, then hang up", "end it", "should I hang up?"]) {
      expect(spokenHangUp(text), text).toBe(false);
    }
  });

  it("tells the voice to delegate a hang-up request and never to end a call on its own", () => {
    expect(callInstructions({ name: "Rigel" })).toContain("- The user clearly asks you to hang up or end the call. Never end or offer to end the call on your own.");
  });
});
