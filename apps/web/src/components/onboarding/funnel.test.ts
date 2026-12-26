import { describe, expect, it } from "vite-plus/test";
import { AI_TILES, aiName, aiTiles, autoConnects, freeModel, funnelSteps, nextStep, previousStep } from "./funnel";

const ai = (instanceId: string, driverKind: string, ready = false, extra: Record<string, unknown> = {}) => ({
  instanceId, driverKind, displayName: instanceId, access: "subscription", snapshot: { state: ready ? "available" : "unavailable", ...extra },
});
const ready = (instance: { snapshot: { state: string } }) => instance.snapshot.state === "available";

describe("the funnel's steps", () => {
  it("is two screens: the hello, then the one AI choice", () => {
    const steps = funnelSteps({});
    expect(steps).toEqual(["welcome", "ai"]);
    expect(nextStep(steps, "welcome")).toBe("ai");
    expect(nextStep(steps, "ai"), "the chat comes after it").toBeNull();
    expect(previousStep(steps, "ai")).toBe("welcome");
    expect(previousStep(steps, "welcome")).toBeNull();
  });

  it("goes from the hello straight to the chat when an AI of the person's own is signed in here", () => {
    expect(funnelSteps({ aiFound: true })).toEqual(["welcome"]);
    expect(nextStep(["welcome"], "welcome"), "the chat").toBeNull();
  });

  it("always has the grid's eight AIs, in the Connect an AI dialog's order", () => {
    expect(AI_TILES.map((tile) => tile.id)).toEqual(["chatgpt", "claude", "grok", "antigravity", "cursor", "copilot", "openrouter", "local"]);
  });

  it("asks about the person's skills last, and only where some were found", () => {
    expect(funnelSteps({ skillsFound: true })).toEqual(["welcome", "ai", "skills"]);
    expect(funnelSteps({ aiFound: true, skillsFound: true })).toEqual(["welcome", "skills"]);
    expect(funnelSteps({ skillsFound: false })).toEqual(["welcome", "ai"]);
  });

  it("asks about a voice after the AI and before the skills, on a computer with no voice yet", () => {
    const steps = funnelSteps({ voiceMissing: true, skillsFound: true });
    expect(steps).toEqual(["welcome", "ai", "voice", "skills"]);
    expect(nextStep(steps, "ai")).toBe("voice");
    expect(previousStep(steps, "skills")).toBe("voice");
    expect(funnelSteps({ aiFound: true, voiceMissing: true })).toEqual(["welcome", "voice"]);
  });
});

describe("the AI grid", () => {
  it("names each AI as people know it, in a fixed order, with only the ones this app can connect", () => {
    const tiles = aiTiles([ai("claude", "claudeAgent"), ai("chatgpt", "codex"), ai("antigravity", "antigravityAgent"), ai("openrouter", "openai-compat")], ready);
    expect(tiles.map((tile) => [tile.id, tile.label, tile.instance.instanceId])).toEqual([
      ["chatgpt", "ChatGPT", "chatgpt"], ["claude", "Claude", "claude"], ["antigravity", "Antigravity", "antigravity"], ["openrouter", "OpenRouter", "openrouter"],
    ]);
    expect(aiName({ instanceId: "chatgpt", driverKind: "codex", displayName: "ChatGPT plan" })).toBe("ChatGPT");
    expect(aiName({ instanceId: "kimi", driverKind: "kimiAgent", displayName: "Kimi" })).toBe("Kimi");
  });

  it("lets a signed-in one stand for its tile", () => {
    const tiles = aiTiles([ai("chatgpt", "codex"), ai("codex", "codex", true)], ready);
    expect(tiles[0]!.instance.instanceId).toBe("codex");
  });

  it("never offers an AI whose saved driver this build lacks, falling back to one of its kind it does know", () => {
    const unknown = (instanceId: string) => ({ ...ai(instanceId, "not-a-real-driver"), unknownDriver: true as const });
    const tiles = aiTiles([ai("claude", "claudeAgent"), unknown("openaiCompat"), unknown("cursor"), unknown("chatgpt"), ai("codex", "codex")], ready);
    expect(tiles.map((tile) => [tile.id, tile.instance.instanceId])).toEqual([["chatgpt", "codex"], ["claude", "claude"]]);
    expect(tiles[0]!.candidates.map((candidate) => candidate.instanceId)).toEqual(["codex"]);
  });

  it("offers the free model only when it is ready", () => {
    expect(freeModel([ai("opencodeGo", "opencodeGo", true, { freeFallback: true })], ready)?.instanceId).toBe("opencodeGo");
    expect(freeModel([ai("opencodeGo", "opencodeGo", false, { freeFallback: true })], ready)).toBeUndefined();
  });
});

describe("the AIs the first run connects by itself", () => {
  const found = { found: true as const };
  it("connects every ready AI the server only found here, never one chosen already, signed out or silent on its test", () => {
    const claude = { ...ai("claude", "claudeAgent", true), ...found };
    const codex = { ...ai("codex", "codex", true), ...found };
    const grok = ai("grok", "grokAgent", true);
    const cursor = { ...ai("cursor", "cursorAgent", false), ...found };
    const all = [claude, codex, grok, cursor];
    expect(autoConnects(all, ready).map((one) => one.instanceId)).toEqual(["claude", "codex"]);
    expect(autoConnects(all, ready, ["codex"]).map((one) => one.instanceId), "its test went unanswered").toEqual(["claude"]);
  });
});
