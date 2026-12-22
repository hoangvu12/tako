import { describe, expect, it } from "vite-plus/test";

import type { Bot, InstanceInfo } from "@/state/store";
import { switchEveryBot, type DeviceModels, type SaveAnswer } from "./model-for-all";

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

function person(bots: Bot[], { opened = bots[0]!, saves = {}, confirmed = false }: { opened?: Bot; saves?: Record<string, SaveAnswer | Promise<SaveAnswer>>; confirmed?: boolean } = {}) {
  const asked: string[] = [];
  const answers = new Map<string, (models: DeviceModels) => void>();
  const sent: string[] = [];
  const picker = new AbortController();
  const now = { bots: bots as readonly Bot[] };
  const outcome = switchEveryBot({ instance: shared, model: "new-model", pickedFrom: { device: opened.device?.id ?? "", models: [shared] } }, {
    opened: { botId: opened.id, threadId: opened.threadId },
    bots: () => now.bots,
    modelsOf: (device) => { asked.push(device); return new Promise((resolve) => { answers.set(device, resolve); }); },
    save: async ({ bot: { name } }) => { sent.push(name); return saves[name] ?? SAVED; },
    saveForNewBots: async (device) => { sent.push(`new bots on ${device || "this device"}`); return saves[`new:${device}`] ?? SAVED; },
    closed: picker.signal,
  }, confirmed);
  const answer = async (device: string, models: DeviceModels = [shared]) => {
    await expect.poll(() => answers.has(device)).toBe(true);
    answers.get(device)!(models);
  };
  return { asked, sent, now, answer, outcome, close: () => picker.abort() };
}

describe("one model for every bot", () => {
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

  it("asks first when a bot's approvals would go back to Ask, and sends nothing until then", async () => {
    const claude = { ...shared, instanceId: "claude", driverKind: "claudeAgent" } as InstanceInfo;
    const trusted = bot("Juniper", "laptop-c", { approvalMode: "custom", modelSelection: { instanceId: "claude", model: "old-model" } });
    const first = person([atlas, trusted]);
    await first.answer("laptop-c", [shared, claude]);
    expect(await first.outcome).toEqual({ result: "needsConfirm" });
    expect(first.sent).toEqual([]);

    const confirmed = person([atlas, trusted], { confirmed: true });
    await confirmed.answer("laptop-c", [shared, claude]);
    expect(await confirmed.outcome).toMatchObject({ text: "All 2 bots now use OpenAI new-model: Atlas, Juniper." });
  });
});
