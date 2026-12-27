import { describe, expect, it } from "vite-plus/test";

import type { Bot, InstanceInfo, ModelSelection } from "@/state/store";
import { levelForEveryBot, switchEveryBot, type DeviceModels, type SaveAnswer } from "./model-for-all";

const ai = (...models: string[]) => ({
  instanceId: "shared", driverKind: "codex", displayName: "Shared AI", enabled: true, status: "ready",
  models: { default: models[0], options: models.map((id) => ({ id, label: id })) }, snapshot: { state: "available", authenticated: true },
}) as unknown as InstanceInfo;
const shared = ai("old-model", "new-model");
const bot = (name: string, device?: string, more: Partial<Bot> = {}): Bot => ({
  id: name.toLowerCase(), threadId: `${name.toLowerCase()}-thread`, name, messages: [], modelSelection: { instanceId: "shared", model: "old-model" },
  ...(device ? { device: { id: device, name: device }, deviceOffline: false } : {}), ...more,
}) as unknown as Bot;
const SAVED: SaveAnswer = { saved: true };
const refused = (reason: string): SaveAnswer => ({ saved: false, reason });
const atlas = bot("Atlas");
const juniper = bot("Juniper", "laptop-c");
const moss = bot("Moss", "server-a");

function person(bots: Bot[], { opened = bots[0]!, saves = {} }: { opened?: Bot; saves?: Record<string, SaveAnswer | Promise<SaveAnswer>> } = {}) {
  const asked: string[] = [];
  const answers = new Map<string, (models: DeviceModels) => void>();
  const sent: string[] = [];
  const choices: Record<string, ModelSelection> = {};
  const picker = new AbortController();
  const now = { bots: bots as readonly Bot[] };
  const outcome = switchEveryBot({ instance: shared, model: "new-model", pickedFrom: { device: opened.device?.id ?? "", models: [shared] } }, {
    opened: { botId: opened.id, threadId: opened.threadId },
    bots: () => now.bots,
    modelsOf: (device) => { asked.push(device); return new Promise((resolve) => { answers.set(device, resolve); }); },
    save: async ({ bot: { name }, selection }) => { sent.push(name); choices[name] = selection; return saves[name] ?? SAVED; },
    saveForNewBots: async (device, selection) => { sent.push(`new bots on ${device || "this device"}`); choices["new bots"] = selection; return saves[`new:${device}`] ?? SAVED; },
    closed: picker.signal,
  });
  const answer = async (device: string, models: DeviceModels = [shared]) => {
    await expect.poll(() => answers.has(device)).toBe(true);
    answers.get(device)!(models);
  };
  return { asked, sent, choices, now, answer, outcome, close: () => picker.abort() };
}

describe("one model for every bot", () => {
  it("gives every bot the picked bot's thinking level, and switches fast mode on for none of them", async () => {
    const fastAndHigh = bot("Atlas", undefined, { modelSelection: { instanceId: "shared", model: "old-model", effort: "high", fastMode: true } });
    const run = person([fastAndHigh, bot("Sage"), bot("Wren", undefined, { modelSelection: { instanceId: "other", model: "its-model", effort: "low", fastMode: true } })]);
    await run.outcome;
    const picked = { instanceId: "shared", model: "new-model", effort: "high" };
    expect(run.choices).toEqual({ Atlas: picked, Sage: picked, Wren: picked, "new bots": { instanceId: "shared", model: "new-model" } });
  });

  it("leaves fast mode on for a bot that had it on the picked model already", async () => {
    const alreadyFast = bot("Sage", undefined, { modelSelection: { instanceId: "shared", model: "new-model", fastMode: true } });
    const run = person([bot("Atlas", undefined, { modelSelection: { instanceId: "shared", model: "old-model", effort: "medium" } }), alreadyFast, bot("Wren")]);
    await run.outcome;
    expect(run.choices).toEqual({
      Atlas: { instanceId: "shared", model: "new-model", effort: "medium" },
      Sage: { instanceId: "shared", model: "new-model", effort: "medium", fastMode: true },
      Wren: { instanceId: "shared", model: "new-model", effort: "medium" },
      "new bots": { instanceId: "shared", model: "new-model" },
    });
  });

  it("waits for a device's models, sends to its bots, and reports them once each is saved", async () => {
    let saved!: (answer: SaveAnswer) => void;
    const run = person([atlas, juniper], { saves: { Juniper: new Promise((resolve) => { saved = resolve; }) } });
    await expect.poll(() => run.asked).toContain("laptop-c");
    expect(run.sent).toEqual([]);
    await run.answer("laptop-c");
    await expect.poll(() => run.sent).toEqual(["Atlas", "Juniper", "new bots on this device", "new bots on laptop-c"]);
    let reported = false;
    void run.outcome.then(() => { reported = true; });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reported).toBe(false);
    saved(SAVED);
    expect(await run.outcome).toEqual({ result: "answered", text: "All 2 bots now use OpenAI new-model: Atlas, Juniper.", anySaved: true, allSaved: true });
  });

  it("says which save was refused and why, and counts only the bots that were saved", async () => {
    const run = person([atlas, juniper, bot("Sage")], { saves: { Juniper: refused("laptop-c is offline, so nothing was changed."), "new:laptop-c": refused("laptop-c is offline.") } });
    await run.answer("laptop-c");
    expect(await run.outcome).toEqual({ result: "answered", anySaved: true, allSaved: false,
      text: "2 bots now use OpenAI new-model: Atlas, Sage. Not changed: Juniper. laptop-c is offline, so nothing was changed. New bots don't start on it. laptop-c is offline." });
  });

  it("claims no bot when the settings were saved but every bot's own change was refused", async () => {
    const run = person([atlas, juniper], { saves: { Atlas: refused("Atlas is replying."), Juniper: refused("Juniper is replying.") } });
    await run.answer("laptop-c");
    expect(await run.outcome).toEqual({ result: "answered", text: "Not changed: Atlas. Atlas is replying. Not changed: Juniper. Juniper is replying.", anySaved: false, allSaved: false });
  });

  it("claims nothing when the bots' changes and the settings were all refused", async () => {
    const no = refused("Try again later.");
    const run = person([atlas, juniper], { saves: { Atlas: no, Juniper: no, "new:": no, "new:laptop-c": no } });
    await run.answer("laptop-c");
    expect(await run.outcome).toEqual({ result: "answered", text: "Not changed: Atlas, Juniper. Try again later. New bots don't start on it. Try again later.", anySaved: false, allSaved: false });
  });

  it("claims no bot when every save was refused", async () => {
    const run = person([atlas], { saves: { Atlas: refused("Try again later.") } });
    expect(await run.outcome).toEqual({ result: "answered", text: "Not changed: Atlas. Try again later.", anySaved: false, allSaved: false });
  });

  it("asks the new device of a bot that moved while it waited", async () => {
    const run = person([atlas, juniper]);
    await expect.poll(() => run.asked).toContain("laptop-c");
    run.now.bots = [atlas, bot("Juniper", "server-a")];
    await run.answer("laptop-c");
    await run.answer("server-a", [ai("old-model")]);
    expect(await run.outcome).toMatchObject({ text: "Atlas now uses OpenAI new-model. Kept their model, because their device is offline or doesn't have this one: Juniper." });
    expect(run.sent).toEqual(["Atlas", "new bots on this device"]);
  });

  it("includes a bot added while it waited", async () => {
    const run = person([atlas, juniper]);
    await expect.poll(() => run.asked).toContain("laptop-c");
    run.now.bots = [atlas, juniper, moss];
    await run.answer("laptop-c");
    await run.answer("server-a");
    expect(await run.outcome).toMatchObject({ text: "All 3 bots now use OpenAI new-model: Atlas, Juniper, Moss." });
  });

  it("sends nothing to a bot deleted while it waited", async () => {
    const run = person([atlas, juniper, moss]);
    await expect.poll(() => run.asked).toContain("laptop-c");
    run.now.bots = [atlas, moss];
    await run.answer("laptop-c");
    await run.answer("server-a");
    expect(await run.outcome).toMatchObject({ text: "All 2 bots now use OpenAI new-model: Atlas, Moss." });
    expect(run.sent).not.toContain("Juniper");
    expect(run.sent).not.toContain("new bots on laptop-c");
  });

  it("stops when the bot it was picked for is deleted while it waited", async () => {
    const run = person([atlas, juniper]);
    await expect.poll(() => run.asked).toContain("laptop-c");
    run.now.bots = [juniper];
    await run.answer("laptop-c");
    expect(await run.outcome).toEqual({ result: "stopped" });
    expect(run.sent).toEqual([]);
  });

  it("stops when its picker closes by itself while it waited", async () => {
    const run = person([atlas, juniper]);
    await expect.poll(() => run.asked).toContain("laptop-c");
    run.close();
    await run.answer("laptop-c");
    expect(await run.outcome).toEqual({ result: "stopped" });
    expect(run.sent).toEqual([]);
  });

  it("leaves a device alone that is offline from the start, and names its bots", async () => {
    const run = person([atlas, { ...juniper, deviceOffline: true }]);
    expect(await run.outcome).toMatchObject({ text: "Atlas now uses OpenAI new-model. Kept their model, because their device is offline or doesn't have this one: Juniper." });
    expect(run.asked).toEqual([]);
    expect(run.sent).toEqual(["Atlas", "new bots on this device"]);
  });

  it("leaves a device alone that goes offline while it waited", async () => {
    const run = person([atlas, juniper]);
    await expect.poll(() => run.asked).toContain("laptop-c");
    run.now.bots = [atlas, { ...juniper, deviceOffline: true }];
    await run.answer("laptop-c");
    expect(await run.outcome).toMatchObject({ text: "Atlas now uses OpenAI new-model. Kept their model, because their device is offline or doesn't have this one: Juniper." });
    expect(run.sent).toEqual(["Atlas", "new bots on this device"]);
  });

  it("stops, naming the device, when the picked bot's own device goes offline while it waited", async () => {
    const run = person([juniper, atlas]);
    await expect.poll(() => run.asked).toContain("");
    run.now.bots = [{ ...juniper, deviceOffline: true }, atlas];
    await run.answer("");
    expect(await run.outcome).toEqual({ result: "stopped", text: "laptop-c went offline, so no bot was changed." });
    expect(run.sent).toEqual([]);
  });

  it("says a device didn't answer when its models could not be read", async () => {
    const run = person([atlas, juniper]);
    await run.answer("laptop-c", "unanswered");
    expect(await run.outcome).toMatchObject({ text: "Atlas now uses OpenAI new-model. Not changed: Juniper. laptop-c didn't answer.", allSaved: false });
    expect(run.sent).toEqual(["Atlas", "new bots on this device"]);
  });
});

describe("one thinking level for every bot", () => {
  const on = (name: string, model: string, more: Partial<Bot> = {}) => bot(name, undefined, { modelSelection: { instanceId: "shared", model }, ...more });
  const opened = { botId: "atlas", threadId: "atlas-thread" };

  it("names the bots on the picked model that took the level, and leaves the bots on other models out", async () => {
    const sent: string[] = [];
    const answer = await levelForEveryBot({ selection: { instanceId: "shared", model: "new-model", effort: "high" }, name: "OpenAI new-model · High", opened },
      [on("Atlas", "new-model"), on("Sage", "new-model"), on("Wren", "old-model")], async ({ bot: { name }, selection }) => { sent.push(`${name}: ${selection.effort}`); return SAVED; });
    expect(sent).toEqual(["Atlas: high", "Sage: high"]);
    expect(answer).toEqual({ text: "2 bots now use OpenAI new-model · High: Atlas, Sage.", anySaved: true });
  });

  it("says which bot refused it and why", async () => {
    const answer = await levelForEveryBot({ selection: { instanceId: "shared", model: "new-model" }, name: "OpenAI new-model · Default", opened },
      [on("Atlas", "new-model"), on("Sage", "new-model")], async ({ bot: { name } }) => (name === "Sage" ? refused("Sage is on a computer that is off.") : SAVED));
    expect(answer).toEqual({ text: "Atlas now uses OpenAI new-model · Default. Not changed: Sage. Sage is on a computer that is off.", anySaved: true });
  });
});
