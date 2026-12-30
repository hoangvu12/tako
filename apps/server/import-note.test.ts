import { describe, expect, it } from "vite-plus/test";

import { importNoteSchema } from "../../packages/shared/import-note.ts";
import { importedSoul } from "../../packages/shared/imported-soul.ts";
import { importNoteText } from "./import-note.ts";

describe("the first bot's note after a bring-in", () => {
  it("says briefly what came in and where it went, in sentence case, never an em dash", () => {
    const text = importNoteText({
      from: ["Hermes Agent", "Claude Code"], bots: ["Hermes", "Coder", "Code Reviewer"], facts: 3, memories: 5, skills: 4,
      routines: 2, instructions: ["Claude Code"], reconnect: 1,
    })!;
    expect(text).toBe([
      "I brought in what you had in Hermes Agent and Claude Code:",
      "- 3 new bots: Hermes, Coder, and Code Reviewer",
      "- 3 things about you, now in about me",
      "- 5 memories, kept in memory",
      "- Your instructions from Claude Code, in my notes",
      "- 4 skills",
      "",
      "2 routines came over paused: switch one on when you want it. Connect 1 app again in apps for the bot that used it. Ask me about any of it.",
    ].join("\n"));
    expect(text).not.toMatch(/\u2014/);
  });

  it("as the bringing in starts, says it got them and is setting things up", () => {
    expect(importNoteText({ from: ["ChatGPT"], start: true })).toBe("Got it. Setting up your bots, memories and routines now…");
  });

  it("says when the notes were cut off, and when nothing in them was new", () => {
    expect(importNoteText({ from: ["Grok Bot"], bots: ["Kiln"], partial: true })).toMatch(/The end of your notes was cut off\. Ask for the rest and paste it here too\. Ask me about any of it\.$/);
    expect(importNoteText({ from: ["Claude"], joined: 2 })).toContain("\n- 2 bots already here, with more of what they knew\n");
    expect(importNoteText({ from: ["Grok Bot"], nothingNew: true })).toBe("Nothing new from Grok Bot: it was all here already.");
    expect(importNoteText({ from: ["Grok Bot"], nothingNew: true, failed: true })).toBe("A few things couldn't come in. Try again from settings → general → bring in from other apps.");
  });

  it("names what did not come in, and the bots not connected to their chat apps", () => {
    expect(importNoteText({ from: ["Gemini"], nothingNew: true, notIn: ["Tone check", "Packing list"] })).toBe("Couldn't bring in Tone check and Packing list.");
    expect(importNoteText({ from: ["Gemini"], facts: 2, notIn: ["Tone check"] })).toMatch(/\n\nCouldn't bring in Tone check\. Ask me about any of it\.$/);
    expect(importNoteText({ from: ["OpenClaw"], bots: ["Atlas"], notConnected: [{ bot: "Atlas", apps: ["Telegram", "Discord"] }] }))
      .toMatch(/\n\nAtlas isn't connected to Telegram and Discord\. Connect it in the bot's details → channels\. Ask me about any of it\.$/);
  });

  it("says where facts that didn't fit in About me went", () => {
    expect(importNoteText({ from: ["ChatGPT"], facts: 40, aboutInMemory: 12 })).toContain("\n- 40 things about you, now in about me\n- 12 more things about you that didn't fit in about me, kept in memory\n");
  });

  it("says it found the notes in Downloads when they came by themselves", () => {
    expect(importNoteText({ from: ["ChatGPT"], facts: 4, via: "downloads" })).toMatch(/^I found your notes from ChatGPT in Downloads and brought them in:\n- 4 things about you/);
  });

  it("is nothing when nothing came in, and takes counts and names only", () => {
    expect(importNoteText({ from: ["Codex"] })).toBeNull();
    expect(importNoteSchema.safeParse({ from: ["Codex"], text: "anything I like" }).success).toBe(false);
    expect(importNoteSchema.safeParse({ from: [] }).success).toBe(false);
    expect(importNoteSchema.parse({ from: ["  Hermes\u0000 Agent "] }).from).toEqual(["Hermes Agent"]);
  });
});

describe("an imported bot's instructions", () => {
  const facts = { name: "Scout", title: "Researcher", description: "Finds sources.", instructions: "Always cite sources.", from: "OpenClaw",
    topics: ["memory/openclaw-setup.md"], skills: ["sources"], routines: ["News sweep"], apps: ["Linear"], aboutMe: true };

  it("keep the source's words whole inside the working shape", () => {
    const soul = importedSoul(facts, 24_000);
    for (const part of ["## What you are for\nYou are Scout, Researcher. Finds sources.", "## Your instructions from OpenClaw\nAlways cite sources.",
      "## What you know", "memory/openclaw-setup.md", "in their about me", "## Skills", "sources", "## Routines\nThese came over paused: News sweep.",
      "## Apps\nIn OpenClaw you used Linear.", "## Limits", "## Reporting back"]) expect(soul).toContain(part);
    expect(soul).not.toMatch(/\u2014|\bTako\b/);
  });

  it("fit the limit by cutting the source's words from the end, and say so", () => {
    const soul = importedSoul({ ...facts, instructions: "x".repeat(30_000) }, 24_000);
    expect(new TextEncoder().encode(soul).length).toBeLessThanOrEqual(24_000);
    expect(soul).toContain("(The rest of the original was too long to keep here.)");
    expect(soul).toContain("## Reporting back");
    expect(importedSoul({ ...facts, instructions: "" }, 24_000)).toContain("OpenClaw kept no written instructions for you.");
  });

  it("name the routines that were not made here, with the topic that keeps them", () => {
    const soul = importedSoul({ ...facts, notSetUp: { routines: ["On deploy"], topic: "memory/openclaw-event-routines.md" } }, 24_000);
    expect(soul).toContain("## Routines\nThese came over paused: News sweep.");
    expect(soul).toContain("These were not set up here: On deploy.");
    expect(soul).toContain("memory/openclaw-event-routines.md. When asked about your routines, name these too");
    expect(importedSoul(facts, 24_000)).not.toContain("not set up here");
  });
});
