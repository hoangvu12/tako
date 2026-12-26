import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { VoiceConfig } from "./config.ts";
import { agentInUse, createElevenLabsAgents, type ElevenLabsAgents } from "./elevenlabs-agents.ts";
import { STAND_IN_KEYS } from "./stand-in/call.ts";
import { addOwnAgent, startElevenLabsStandIn } from "./stand-in/elevenlabs.ts";

let standIn: Awaited<ReturnType<typeof startElevenLabsStandIn>>;
let saved: VoiceConfig;
let key: string;
let agents: ElevenLabsAgents;

beforeEach(async () => {
  standIn = await startElevenLabsStandIn();
  saved = {};
  key = STAND_IN_KEYS.good;
  agents = createElevenLabsAgents({
    apiUrl: standIn.env.TAKO_ELEVENLABS_CALLS_API!, key: () => key, saved: () => saved,
    save: async (patch) => { saved = { ...saved, ...patch }; },
  });
});
afterEach(() => standIn.stop());

const names = () => [...standIn.account.agents.values()].map(({ name }) => name);

describe("Tako's own ElevenLabs agent", () => {
  it("is made once, private, with the tools a call needs, and never by looking", async () => {
    expect(await agents.state()).toEqual({ agent: null, takoAgent: false });
    await agents.list();
    expect(names()).toEqual([]);

    const [first, second] = await Promise.all([agents.use({ whose: "tako" }), agents.use({ whose: "tako" })]);
    expect(first).toEqual({ agent: { whose: "tako", id: agentInUse(saved)!.id, name: "Tako" }, check: { ok: true }, takoAgent: true });
    expect(second).toEqual(first);
    expect(names()).toEqual(["Tako"]);
    expect(standIn.account.agents.get(first.agent!.id)).toMatchObject({ platform_settings: { auth: { enable_auth: true } } });
    expect([...standIn.account.tools.values()].map(({ tool_config: { name } }) => name)).toEqual(["delegate", "end_call"]);
  });

  it("leaves an agent of the same name alone, when it is made and when it is removed", async () => {
    const theirs = addOwnAgent(standIn.account, "Tako");
    const { agent } = await agents.use({ whose: "tako" });
    expect(agent!.id).not.toBe(theirs);
    expect(await agents.list()).toEqual([{ id: theirs, name: "Tako" }]);
    expect(await agents.removeTako()).toEqual({ agent: null, takoAgent: false });
    expect([...standIn.account.agents.keys()]).toEqual([theirs]);
    expect([...standIn.account.tools.keys()]).toEqual(["own_tool_1"]);
  });

  it("is missed when someone deleted it, and made again when asked for", async () => {
    const { agent } = await agents.use({ whose: "tako" });
    standIn.account.agents.delete(agent!.id);
    expect(await agents.state()).toMatchObject({ agent: { id: agent!.id }, check: { ok: false, reason: "gone" }, takoAgent: false });
    const again = await agents.use({ whose: "tako" });
    expect(again.check).toEqual({ ok: true });
    expect(standIn.account.agents.size).toBe(1);
    expect(standIn.account.tools.size).toBe(2);
  });

  it.each<[string, (config: { agent: { prompt: { llm?: string } }; language_presets: Record<string, object> }) => void]>([
    ["lacks a language", (config) => { delete config.language_presets.ca; }],
    ["thinks with another model", (config) => { config.agent.prompt.llm = "deepseek-v41-flash"; }],
  ])("says it is outdated when it %s, and is made again when asked for", async (_what, makeOutdated) => {
    const { agent, ...first } = await agents.use({ whose: "tako" });
    expect(first).not.toHaveProperty("outdated");
    makeOutdated(standIn.account.agents.get(agent!.id)!.conversation_config);
    expect(await agents.state()).toMatchObject({ agent: { id: agent!.id }, check: { ok: true }, outdated: true });
    const again = await agents.use({ whose: "tako" });
    expect(again).not.toHaveProperty("outdated");
    expect(again.agent!.id).not.toBe(agent!.id);
    expect([...standIn.account.agents.keys()]).toEqual([again.agent!.id]);
  });

  it("stays in the account while calls are off, and is used again", async () => {
    const { agent } = await agents.use({ whose: "tako" });
    expect(await agents.stop()).toEqual({ agent: null, takoAgent: true });
    expect((await agents.use({ whose: "tako" })).agent!.id).toBe(agent!.id);
  });

  it("is not said to be in the account once someone deleted it, while an own agent takes the calls and while calls are off", async () => {
    const own = addOwnAgent(standIn.account, "Reception");
    const { agent } = await agents.use({ whose: "tako" });
    expect(await agents.use({ whose: "own", id: own })).toMatchObject({ agent: { whose: "own" }, takoAgent: true });
    standIn.account.agents.delete(agent!.id);
    expect(await agents.state()).toMatchObject({ agent: { whose: "own", id: own }, check: { ok: true }, takoAgent: false });
    expect(await agents.stop()).toEqual({ agent: null, takoAgent: false });
  });

  it("is still said to be in the account when ElevenLabs cannot be asked", async () => {
    await agents.use({ whose: "tako" });
    await agents.stop();
    key = "a-wrong-key";
    expect(await agents.state()).toEqual({ agent: null, takoAgent: true });
  });

  it("is not made with a key ElevenLabs refuses", async () => {
    key = "a-wrong-key";
    expect(await agents.use({ whose: "tako" })).toEqual({ agent: null, takoAgent: false, refused: { ok: false, reason: "key" } });
    await expect(agents.list()).rejects.toMatchObject({ why: "key" });
  });
});

describe("an ElevenLabs agent of the person's own", () => {
  it("is picked from every page of the account's list, and never changed", async () => {
    const ids = ["Reception", "Sales", "Night desk"].map((name) => addOwnAgent(standIn.account, name));
    const before = structuredClone(standIn.account);
    expect(await agents.list()).toEqual([{ id: ids[0], name: "Reception" }, { id: ids[1], name: "Sales" }, { id: ids[2], name: "Night desk" }]);
    expect(await agents.use({ whose: "own", id: ids[2]! })).toEqual({ agent: { whose: "own", id: ids[2], name: "Night desk" }, check: { ok: true }, takoAgent: false });
    await agents.stop();
    await agents.removeTako();
    expect(standIn.account).toEqual(before);
  });

  it.each(["private", "voice", "instructions", "job-tool", "sound"] as const)("is not taken while it lacks this: %s", async (missing) => {
    const id = addOwnAgent(standIn.account, "Reception", missing);
    expect(await agents.use({ whose: "own", id })).toEqual({ agent: null, takoAgent: false, refused: { ok: false, reason: "not-ready", needs: [missing] } });
    expect(agentInUse(saved)).toBeNull();
  });

  it("is checked again as its owner has it now", async () => {
    const id = addOwnAgent(standIn.account, "Reception");
    await agents.use({ whose: "own", id });
    standIn.account.agents.get(id)!.platform_settings.auth.enable_auth = false;
    expect((await agents.state()).check).toEqual({ ok: false, reason: "not-ready", needs: ["private"] });
  });
});
