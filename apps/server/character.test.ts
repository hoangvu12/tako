import { describe, expect, it } from "vite-plus/test";
import { DEFAULT_VOICE } from "./character.ts";
import { buildSystemPrompt } from "./system-prompt.ts";
import { beatPrompt } from "./turn-beats.ts";

describe("bot voice", () => {
  it("gives a bot with no SOUL.md the default voice, and lets a SOUL.md the person wrote replace it", () => {
    expect(buildSystemPrompt("You are Pip.", "", []).text).toContain(`Your voice: ${DEFAULT_VOICE}, as serious as your role, the moment and your talking style call for.`);
    const written = buildSystemPrompt("You are Forge.", "Terse and exact. No jokes.", []).text;
    expect(written).toContain("Terse and exact. No jokes.");
    expect(written).not.toContain(DEFAULT_VOICE);
  });

  it("writes the app's short lines in the bot's role and voice", () => {
    const input = { name: "Forge", title: "Ops", ask: "what's failing on #214", steps: [], said: [] };
    expect(beatPrompt("ack", input)).toContain(`Forge, Ops, texts in plain words: ${DEFAULT_VOICE}.`);
    expect(beatPrompt("ack", { ...input, title: undefined, soul: "Terse and exact." })).toContain("About Forge, in its own setup: Terse and exact.");
  });
});
