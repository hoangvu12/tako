import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

import { leaveCardsOpen } from "../testing/leave-cards-open.ts";
import { setMode } from "../testing/permission-mode.ts";
import { ALOUD_ANSWER, BACKGROUND_ANSWER, BLOCKED_ANSWER, LONG_ANSWER, SHORT_ANSWER, type Bot, base, blockedResults, createBot, get, isBusy, lines, onACallServer, output, post, refuseSteer, release, startCall, stop, toolCalls } from "./testing/call-server.ts";

const posixOnly = describe.skipIf(process.platform === "win32");
const START_THREAD = { name: "start_thread", input: { title: "Laptops", message: "WEIGH-THEM" } };
const heldUntilRelease = (turn: string) => ({ name: "Bash", input: { command: "weigh" }, hold: true, for: turn });

posixOnly("a call through a voice service", () => {
  onACallServer();

  it("hands a job over, goes on talking, and says the short version of the result when it comes", async () => {
    const bot = await createBot("works");
    const { call, sound, line, page, hangUp } = await startCall(bot);
    expect(call).toMatchObject({ botId: bot.id, threadId: bot.threadId, client: "desktop", service: "deepgram" });
    expect(call.presetName, "a built-in preset is named by its service").toBeUndefined();
    expect(sound).toEqual({ kind: "relay", outputRate: 24_000 });
    expect(line.settings!.agent.think.prompt).toContain(`You are ${bot.name}`);
    page.socket.send(Buffer.alloc(3_200));
    await line.until(() => line.microphoneBytes === 3_200);

    line.person("com pair the tree lab tops", { delegate: "Compare the Falcon, the Heron and the Wren." });
    const taken = await line.until(() => line.said("FunctionCallResponse")[0]);
    expect(taken).toMatchObject({ id: "fc_1", name: "delegate" });
    await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(true);
    const asked = (await lines(bot.threadId)).find((message) => message.role === "user")!;
    expect(asked).toMatchObject({ text: "Compare the Falcon, the Heron and the Wren.", via: "call", callId: call.callId });

    line.person("while you do that, tell me a joke", { say: "Why did the laptop cross the road?" });
    await page.hearsToTheEnd("Why did the laptop cross the road?");
    expect(page.soundBytes()).toBeGreaterThan(24_000);
    expect(line.said("InjectAgentMessage").filter(({ message }) => message === SHORT_ANSWER)).toEqual([]);
    expect(await isBusy(bot.id)).toBe(true);

    writeFileSync(release, "");
    await line.asksToSay(SHORT_ANSWER);
    await page.hearsToTheEnd(SHORT_ANSWER);
    expect((await lines(bot.threadId)).map(({ text }) => text)).toContain(LONG_ANSWER);
    expect(line.askedToSay.join(" ")).not.toContain(LONG_ANSWER);
    expect(line.toldQuietly).toContainEqual(expect.stringContaining(LONG_ANSWER));
    expect(await hangUp()).toMatchObject({ status: 200, body: { call: { status: "ended", endReason: "hung-up" } } });
  }, 60_000);

  it("says what comes back from a background thread of the bot, long after the turn that was asked for ended", async () => {
    const bot = await createBot();
    const { body: hook } = await post("/api/webhooks", { name: "Laptop watch", prompt: "", botId: bot.id, delivery: "post" });
    const { page } = await startCall(bot);
    const landed = await fetch(hook.credential.url, {
      method: "POST", headers: { authorization: `Bearer ${hook.credential.secret}`, "content-type": "application/json" },
      body: JSON.stringify({ text: "The comparison is ready." }),
    });
    expect(landed.status).toBe(202);
    await page.hearsToTheEnd("The comparison is ready.");
  }, 60_000);

  it.each([
    ["a thread it opened on itself", () => START_THREAD],
    ["another bot", (other: Bot) => ({ name: "coordinate_bots", input: { title: "Laptops", bot_ids: [other.id], message: "WEIGH-THEM" } })],
  ])("says the result of what the bot handed to %s, after having said that it did", async (_whom, tool) => {
    const bot = await createBot("hands"), other = await createBot("hands");
    writeFileSync(toolCalls, JSON.stringify([{ server: "agents", ...tool(other), for: "compare the three laptops" }, heldUntilRelease("WEIGH-THEM")]));
    const { line, page } = await startCall(bot);
    line.person("compare the three laptops", { delegate: "compare the three laptops" });
    await page.hearsToTheEnd("I have someone on it.");
    writeFileSync(release, "");
    await page.hearsToTheEnd(BACKGROUND_ANSWER);
  }, 60_000);

  it("says the result of a thread the bot opened on itself that comes back before the bot has ended its own turn", async () => {
    const bot = await createBot("handsAndAnswersSteers");
    writeFileSync(toolCalls, JSON.stringify([{ server: "agents", ...START_THREAD, for: "compare the three laptops" }, heldUntilRelease("compare the three laptops")]));
    const { line, page } = await startCall(bot);
    line.person("compare the three laptops", { delegate: "compare the three laptops" });
    const cameBack = async () => (await lines(bot.threadId)).find(({ role, text }) => role === "user" && text?.includes("finished"));
    await expect.poll(cameBack, { timeout: 20_000 }).toMatchObject({ steered: true });
    writeFileSync(release, "");
    await page.hearsToTheEnd(BACKGROUND_ANSWER);
  }, 60_000);

  it("approves a request by voice, and the card says it was decided on the call", async () => {
    leaveCardsOpen();
    const bot = await createBot("asks", "fake-model");
    await setMode(base, "supervised");
    try {
      const { line, page } = await startCall(bot);
      line.person("run the check", { delegate: "Run the check" });
      await page.hearsToTheEnd("Yes or no?");
      line.person("yes", { delegate: "Yes" });
      const approved = async () => (await lines(bot.threadId)).find((message) => message.card?.requestId && message.card.answered === "allow")?.card;
      await expect.poll(approved, { timeout: 20_000 }).toMatchObject({ answeredBy: { kind: "loopback", via: "call" } });
      const { requestId } = (await approved())!;
      const decision = async () => (await get("/api/decisions")).decisions.find((row: { requestId?: string; decision: string }) => row.requestId === requestId && row.decision === "user-approved");
      await expect.poll(decision, { timeout: 10_000 }).toMatchObject({ via: "call" });
    } finally {
      await setMode(base, "full");
    }
  }, 60_000);

  it("tells the bot why the second AI blocked its step, asks the person nothing and goes on talking", async () => {
    const bot = await createBot("blocked"), bots = async () => (await get("/api/bots")).bots.length, before = await bots();
    await setMode(base, "auto");
    try {
      const { line, page } = await startCall(bot);
      line.person("tidy up my bots", { delegate: "Tidy up my bots" });
      await page.hearsToTheEnd(BLOCKED_ANSWER);
      expect(readFileSync(blockedResults, "utf8")).toContain("Nobody asked for another bot.");
      expect((await lines(bot.threadId)).filter(({ card }) => card?.requestId)).toEqual([]);
      expect(await bots()).toBe(before);
    } finally {
      await setMode(base, "full");
    }
  }, 60_000);

  it("answers a bot's question by voice, says when an answer could not be used, and takes the next one", async () => {
    leaveCardsOpen();
    const bot = await createBot("questions", "fake-model");
    const { call, line, page } = await startCall(bot);
    line.person("ask me which color", { delegate: "Ask which color" });
    await page.hearsToTheEnd("Which color");
    const question = (await lines(bot.threadId)).find((message) => message.card?.requestId)!;
    const card = async () => (await lines(bot.threadId)).find((message) => message.id === question.id)?.card;

    line.person("Purple", { delegate: "Purple" });
    await page.hearsToTheEnd("I couldn't save your answer.");
    expect(await card()).not.toHaveProperty("answeredText");
    await expect.poll(() => isBusy(bot.id), { timeout: 5_000 }).toBe(false);

    line.person("Blue", { delegate: "Blue" });
    await expect.poll(card, { timeout: 10_000 }).toMatchObject({ answered: "answer", answeredText: "Blue", answeredBy: { kind: "loopback", via: "call" } });
    expect((await lines(bot.threadId)).find((message) => message.role === "user" && message.replyToId === question.id)).toMatchObject({ via: "call", callId: call.callId });
    expect(output).not.toContain("Blue");
  }, 60_000);

  it("gives the bot a job handed over right before the hang-up, and asks for nothing more once it is answered in the chat", async () => {
    const bot = await createBot("hands");
    const { line, hangUp } = await startCall(bot);
    line.person("which one is lighter", { delegate: "Weigh the laptops" });
    await line.until(() => line.said("FunctionCallResponse")[0]);
    await hangUp();
    const written = async () => (await lines(bot.threadId)).filter(({ role, kind }) => kind === "text" && role !== "system").slice(1).map(({ text }) => text);
    await expect.poll(written, { timeout: 20_000 }).toEqual(["Weigh the laptops", ALOUD_ANSWER]);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect(await written()).toEqual(["Weigh the laptops", ALOUD_ANSWER]);
  }, 60_000);

  it("says on the call what the bot sends there and keeps it out of the unread chat, then wakes the bot when the call ends", async () => {
    const bot = await createBot("hands");
    const { call, line, page, hangUp } = await startCall(bot);
    line.person("which one is lighter", { delegate: "Weigh the laptops" });
    await page.hearsToTheEnd(ALOUD_ANSWER);
    expect((await lines(bot.threadId)).filter(({ role, text }) => role === "bot" && text === ALOUD_ANSWER)).toEqual([expect.objectContaining({ via: "call", callId: call.callId })]);
    await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
    await hangUp();
    await expect.poll(async () => (await lines(bot.threadId)).filter(({ role, kind, via }) => role === "bot" && kind === "text" && !via).map(({ text }) => text), { timeout: 20_000 })
      .toContain("You asked me to look at a page, and I am on it.");
    expect((await lines(bot.threadId)).filter(({ role }) => role === "user").map(({ text }) => text)).toEqual(["Weigh the laptops"]);
  }, 60_000);

  it("shows a spoken request at once while the bot works on something it cannot be steered in", async () => {
    const bot = await createBot("hangs", "fake-model");
    expect((await post(`/api/bots/${bot.id}/messages`, { text: "first" })).status).toBe(202);
    await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(true);
    const { call, line, page, hangUp } = await startCall(bot);
    line.person("spell the word banana", { delegate: "Spell banana." });
    const shown = async () => (await lines(bot.threadId)).find(({ text }) => text === "Spell banana.");
    await expect.poll(shown, { timeout: 20_000 }).toMatchObject({ role: "user", via: "call", callId: call.callId, steered: true });
    await stop(bot.id);
    await page.hearsToTheEnd("I've stopped.");
    expect(output).not.toMatch(/banana/i);
    await hangUp();
  }, 60_000);

  it("keeps the call's id on a spoken request the engine refuses to take into its turn", async () => {
    writeFileSync(refuseSteer, "refuse until this test ends");
    const { instances } = await get("/api/instances") as { instances: Array<{ instanceId: string; models: { default: string } }> };
    const bot = await createBot("parked", instances.find(({ instanceId }) => instanceId === "parked")!.models.default);
    expect((await post(`/api/bots/${bot.id}/messages`, { text: "first" })).status).toBe(202);
    await expect.poll(async () => (await lines(bot.threadId)).some(({ card }) => card?.requestId), { timeout: 20_000 }).toBe(true);
    const { call, line, hangUp } = await startCall(bot);
    line.person("steer these queued words", { delegate: "Queued words." });
    await expect.poll(async () => (await lines(bot.threadId)).find(({ text }) => text === "Queued words."), { timeout: 20_000 })
      .toMatchObject({ steered: true, via: "call", callId: call.callId });
    rmSync(refuseSteer);
    await stop(bot.id);
    await hangUp();
  }, 60_000);
});
