import { existsSync } from "node:fs";
import { afterAll, describe, expect, it } from "vite-plus/test";

import type { WireBot } from "../../../packages/shared/wire.ts";
import { agentsEnv } from "../testing/mounted-mcp.ts";
import { setMode } from "../testing/permission-mode.ts";
import { soon } from "../testing/scripted-bots.ts";
import { answerYourComputer, openYourComputerCard, signInAsPerson } from "../testing/your-computer.ts";
import { CLICK, WAIT, scratch, home, desk, api, tools, stopBots, botHere, botOn, mountedFor, threadOnDesk, setMay, NEVER_ON_DESK, answered, withStepsAllowed, READ, startThread, openCards, runCommand, mayOn, computerCards, turn, endTurn, call, done, refused, threadOf, pick, click, action, actionOnDesk, livingOnDesk, workFileOf, runOn, clicks, isBusy, scriptedBot, PRESS, askToCall, answers, nothingLeftOver, onYourDevices } from "../testing/your-devices-rig.ts";

onYourDevices();

afterAll(nothingLeftOver);

describe("the one choice the person made for a computer, the same for every bot", { timeout: 90_000 }, () => {
  it("on Ask every time, asks with one card in a chat, for the screen and for a command there, and not again in that chat", async () => {
    const bot = await scriptedBot("Uma");
    await askToCall(bot, [runOn("desktop-d", "echo reached"), pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId);
    await answered(bot, 3);
    expect(answers()).toEqual([{ text: expect.stringMatching(/^Ran on desktop-d: exit code 0[^]*reached/), failed: false }, expect.anything(), done]);
    await soon(() => isBusy(bot)).toEqual(false);

    await askToCall(bot, [click]);
    await answered(bot, 1);
    expect(answers()).toEqual([done]);
    expect([await computerCards(bot), clicks(desk)]).toEqual([1, 2]);
  });

  it("on Ask every time, a no leaves the computer alone and the next request asks again", async () => {
    const bot = await scriptedBot("Van");
    await askToCall(bot, [pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId, "deny");
    await soon(() => answers().length).toEqual(2);
    expect(answers()[1]).toEqual(refused(expect.stringContaining("so nothing ran")));
    await soon(() => isBusy(bot)).toEqual(false);

    await askToCall(bot, [pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId);
    await answered(bot, 2);
    expect(answers()[1]).toEqual(done);
    expect([await computerCards(bot), clicks(desk)]).toEqual([2, 1]);
  });

  it.each(["supervised", "auto", "full"] as const)("on Ask every time, asks before a command that only reads and before a thread starts there, except with Full access (mode: %s)", async (mode) => {
    const cards = mode === "full" ? 0 : 1;
    for (const [name, step, result] of [[`Reads ${mode}`, runOn("desktop-d", READ), /^Ran on desktop-d: exit code 0/], [`Starts ${mode}`, startThread(`Photos ${mode}`), /\[thread id: [\w-]+\]/]] as const) {
      const bot = await scriptedBot(name);
      await setMode(home.url, mode);
      await askToCall(bot, [step]);
      if (cards) {
        await openYourComputerCard(home.url, bot.threadId);
        expect(answers()).toEqual([]);
        await answerYourComputer(home.url, bot.threadId);
      }
      await answered(bot, 1);
      expect(answers()[0]).toEqual({ text: expect.stringMatching(result), failed: false });
      expect(await computerCards(bot)).toBe(cards);
      await soon(() => isBusy(bot)).toEqual(false);
    }
  });

  it("on Ask every time in Supervised, asks about the computer first and about the press only after the yes", async () => {
    const bot = await scriptedBot("Presses");
    const before = clicks(desk);
    await setMode(home.url, "supervised");
    await askToCall(bot, [pick("desktop-d"), click]);
    await openYourComputerCard(home.url, bot.threadId);
    expect([await openCards(bot), answers().length, clicks(desk) - before]).toEqual([["computer"], 1, 0]);

    await answerYourComputer(home.url, bot.threadId);
    await soon(() => openCards(bot)).toEqual(["step"]);
    await answered(bot, 2);
    expect([answers()[1], clicks(desk) - before]).toEqual([done, 1]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it.each([["a command", runOn("desktop-d", READ)], ["a thread start", startThread("Late photos")]] as const)("holds %s that waited for its own yes to a Never allow set in the meantime", async (what, step) => {
    const bot = await scriptedBot(`Waits for ${what}`);
    await setMode(home.url, "supervised");
    await askToCall(bot, [step]);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => openCards(bot)).toEqual(["step"]);
    await setMay("never", desk);
    await answered(bot, 1);
    expect(answers()[0]).toEqual(refused(expect.stringContaining(NEVER_ON_DESK)));
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("settles a waiting card as refused when the computer is set to Never allow, and that card can't open the computer again", async () => {
    const bot = await scriptedBot("Nell");
    await askToCall(bot, [runOn("desktop-d", READ)]);
    const { requestId } = await openYourComputerCard(home.url, bot.threadId);
    await setMay("never", desk);
    await soon(() => answers()).toEqual([refused(NEVER_ON_DESK)]);
    expect(await openCards(bot)).toEqual([]);
    for (const always of [true, false]) await api(home, "POST", `threads/${bot.threadId}/respond`, { requestId, behavior: "allow", always }, await signInAsPerson(home.url));
    expect(await mayOn(desk)).toBe("never");
  });

  it("settles every waiting card for a computer with a yes when it is set to Always allow", async () => {
    const [first, second] = [await scriptedBot("Olga"), await botOn(desk, "Otto")];
    await askToCall(first, [runOn("desktop-d", "echo reached")]);
    await openYourComputerCard(home.url, first.threadId);
    const pressed = call(await turn(second, "Press the red button on my computer"), CLICK);
    await openYourComputerCard(home.url, second.threadId);
    await setMay("always", desk);
    await answered(first, 1);
    expect([answers()[0], await pressed]).toEqual([{ text: expect.stringContaining("reached"), failed: false }, done]);
    expect([await openCards(first), await openCards(second)]).toEqual([[], []]);
    await endTurn(second);
  });

  it("asks once when the screen and a command there both need the yes at the same moment", async () => {
    const bot = await botOn(desk, "Pat");
    const mounted = await mountedFor(bot, "Press the button and read the name of my computer");
    const pressed = call(mounted.computer, CLICK), ran = runCommand(mounted, READ);
    await openYourComputerCard(home.url, bot.threadId);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(await computerCards(bot)).toBe(1);
    await answerYourComputer(home.url, bot.threadId);
    expect([await pressed, (await withStepsAllowed(bot, ran)).status, await computerCards(bot)]).toEqual([done, 200, 1]);
    await endTurn(bot);
  });

  it("asks in a chat that used the computer with Full access once the person leaves Full access", async () => {
    const bot = await scriptedBot("Quy");
    await setMode(home.url, "full");
    await askToCall(bot, [runOn("desktop-d", READ), pick("desktop-d"), click]);
    await soon(() => answers().length).toEqual(3);
    await soon(() => isBusy(bot)).toEqual(false);
    await setMode(home.url, "supervised");
    await askToCall(bot, [runOn("desktop-d", READ)]);
    await openYourComputerCard(home.url, bot.threadId);
    expect(answers()).toEqual([]);
    await answerYourComputer(home.url, bot.threadId);
    await answered(bot, 1);
  });

  it("asks before a command there in the turn the person stopped the bot on that computer", async () => {
    const bot = await botOn(desk, "Rae");
    const mounted = await mountedFor(bot, "Wait on my computer");
    const waiting = call(mounted.computer, WAIT);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    stopBots(desk, "pressed");
    await waiting;
    const ran = runCommand(mounted, READ);
    await openYourComputerCard(home.url, bot.threadId);
    expect(await computerCards(bot)).toBe(2);
    await answerYourComputer(home.url, bot.threadId, "deny");
    expect((await ran).status).toBe(403);
    await endTurn(bot);
  });

  it.each(["supervised", "auto", "full"] as const)("on Ask every time, asks before an Action reads a folder there, except with Full access, and never for the chat of a bot that lives there (mode: %s)", async (mode) => {
    const [bot, resident] = [await scriptedBot(`Scouts ${mode}`), await livingOnDesk(`Lives there ${mode}`)];
    await setMode(home.url, mode);
    await askToCall(bot, [actionOnDesk("thread.messages", { id: resident.threadId })]);
    await answered(bot, 1);
    expect([answers()[0]!.failed, await computerCards(bot)]).toEqual([false, 0]);
    await soon(() => isBusy(bot)).toEqual(false);

    await askToCall(bot, [actionOnDesk("team.scout", { cwd: "/tmp" })]);
    if (mode !== "full") {
      await openYourComputerCard(home.url, bot.threadId);
      expect(answers()).toEqual([]);
      await answerYourComputer(home.url, bot.threadId);
    }
    await answered(bot, 1);
    expect([answers()[0]!.failed, await computerCards(bot)]).toEqual([false, mode === "full" ? 0 : 1]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it.each(["supervised", "auto", "full"] as const)("on Never allow, lets no Action read a folder or a work thread there, add a tool server there or make it Home, and still reads the chat of a bot that lives there (mode: %s)", async (mode) => {
    const [bot, resident] = [await scriptedBot(`Acts ${mode}`), await livingOnDesk(`Stays there ${mode}`)];
    await setMode(home.url, "full");
    await askToCall(bot, [startThread(`Sorting ${mode}`)]);
    await soon(() => answers().length).toEqual(1);
    const workThread = /\[thread id: ([\w-]+)\]/.exec(answers()[0]!.text)![1]!;
    await soon(() => isBusy(bot)).toEqual(false);

    await setMode(home.url, mode);
    await setMay("never", desk);
    await askToCall(bot, [
      actionOnDesk("team.scout", { cwd: "/tmp" }), actionOnDesk("thread.messages", { id: workThread }), actionOnDesk("thread.export", { id: workThread }),
      actionOnDesk("mcp.add", { name: "notes", command: "true" }), action("home.set", { home: "desktop-d" }), actionOnDesk("thread.messages", { id: resident.threadId }),
    ]);
    await answered(bot, 6);
    expect(answers().map(({ failed, text }) => failed && text.includes(NEVER_ON_DESK))).toEqual([true, true, true, true, true, false]);
    expect([await computerCards(bot), (await api(home, "GET", "home")).body.home === desk.id]).toEqual([0, false]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it.each(["supervised", "auto", "full"] as const)("on Never allow, lets no Action reach a folder, its files, the tool servers or the browser there through a bot that lives there or bring that bot here, and leaves that bot's own name to the mode (mode: %s)", async (mode) => {
    const [bot, resident] = [await scriptedBot(`Points ${mode}`), await livingOnDesk(`Has a folder ${mode}`)];
    await soon(async () => (await api(home, "GET", `threads/${resident.threadId}/messages?limit=1`)).status).toEqual(200);
    const work = await workFileOf(resident);
    await setMode(home.url, mode);
    await setMay("never", desk);
    await askToCall(bot, [
      action("storage.clean-chat", { bot: resident.id, conversation: resident.threadId }), action("mcp.add", { name: `tools-${mode}`, command: "true", bot: resident.id }), action("browser-sites", { bot: resident.id }),
      action("bot.set-cwd", { id: resident.id, cwd: scratch }), action("thread.reference-files", { id: resident.threadId }), action("thread.create-with-cwd", { id: resident.id, cwd: scratch }),
      action("device-move.start", { botId: resident.id, deviceId: home.id }), action("bot.set-name", { id: resident.id, name: `Renamed ${mode}` }),
    ]);
    await answered(bot, 8);
    expect(answers().map(({ failed, text }) => failed && text.includes(NEVER_ON_DESK))).toEqual([true, true, true, true, true, true, true, false]);
    expect([answers()[7]!.failed, existsSync(work), JSON.stringify((await api(desk, "GET", "mcp/servers")).body).includes(`tools-${mode}`)]).toEqual([false, true, false]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("on Always allow, shows a bot the work folders there in its list of every chat's folder, and on the other two choices leaves them out without a card", async () => {
    const [bot, resident] = [await botHere("Tidies"), await livingOnDesk("Keeps files")];
    await workFileOf(resident);
    const { TAKO_COMMS_TOKEN } = agentsEnv((await mountedFor(bot, "Tidy up the work folders")).agents);
    const listed = async () => {
      const { status, body } = await api(home, "POST", "internal/tako-action", { action: "storage.bot-files" }, { authorization: `Bearer ${TAKO_COMMS_TOKEN}` });
      return { status, namesIt: body.data.bots.some(({ botId }: { botId: string }) => botId === resident.id) };
    };
    expect(await listed()).toEqual({ status: 200, namesIt: false });
    await setMay("always", desk);
    await soon(listed).toEqual({ status: 200, namesIt: true });
    await setMay("never", desk);
    expect(await listed()).toEqual({ status: 200, namesIt: false });
    expect(await computerCards(bot)).toBe(0);
    await endTurn(bot);
  });

  it("on Always allow, still finds the chats and work folders there in the turn the person stopped the bot on that computer", async () => {
    const [bot, resident] = [await botOn(desk, "Looks again"), await livingOnDesk("Pickles")];
    await workFileOf(resident);
    await setMay("always", desk);
    const said = "Pickle the gherkins", thread = await threadOnDesk(bot, said), there = agentsEnv(thread.mounted.agents).TAKO_THREAD_ID;
    const mounted = await mountedFor(bot, "Look around on my computer");
    const { TAKO_COMMS_TOKEN } = agentsEnv(mounted.agents);
    const ask = async (body: object) => (await api(home, "POST", "internal/tako-action", body, { authorization: `Bearer ${TAKO_COMMS_TOKEN}` })).body.data;
    const found = async () => ({
      thread: (await ask({ action: "search", input: { q: said } })).hits.some(({ threadId }: { threadId: string }) => threadId === there),
      folder: (await ask({ action: "storage.bot-files" })).bots.some(({ botId }: { botId: string }) => botId === resident.id),
    });
    await soon(found).toEqual({ thread: true, folder: true });
    const waiting = call(mounted.computer, WAIT);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    stopBots(desk, "pressed");
    await waiting;
    expect(await found()).toEqual({ thread: true, folder: true });
    expect(await computerCards(bot)).toBe(0);
    await thread.end();
    await endTurn(bot);
  });

  it("holds a tool server for a bot that lives there to a Never allow set while its card was open", async () => {
    const [bot, resident] = [await scriptedBot("Adds tools"), await livingOnDesk("Gets tools")];
    await soon(async () => (await api(home, "GET", `threads/${resident.threadId}/messages?limit=1`)).status).toEqual(200);
    await setMode(home.url, "supervised");
    await setMay("always", desk);
    await askToCall(bot, [action("mcp.add", { name: "late-tools", command: "true", bot: resident.id })]);
    await soon(() => openCards(bot)).toEqual(["step"]);
    await setMay("never", desk);
    await answered(bot, 1);
    expect(answers()[0]).toEqual(refused(expect.stringContaining(NEVER_ON_DESK)));
    expect(JSON.stringify((await api(desk, "GET", "mcp/servers")).body)).not.toContain("late-tools");
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("holds an Action whose card was still open to a Never allow set in the meantime", async () => {
    const bot = await scriptedBot("Makes a bot");
    await setMode(home.url, "supervised");
    await askToCall(bot, [action("bot.create-on-device", { onDevice: desk.id, name: "Too late" })]);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => openCards(bot)).toEqual(["step"]);
    await setMay("never", desk);
    await answered(bot, 1);
    expect(answers()[0]).toEqual(refused(expect.stringContaining(NEVER_ON_DESK)));
    expect(((await api(desk, "GET", "bots?messages=0")).body.bots as WireBot[]).map(({ name }) => name)).not.toContain("Too late");
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("with Always allow on the card, lets every bot work there from then on", async () => {
    const [first, second] = [await scriptedBot("Asks first"), await scriptedBot("Comes after")];
    await askToCall(first, [runOn("desktop-d", "echo reached")]);
    const { requestId } = await openYourComputerCard(home.url, first.threadId);
    expect((await api(home, "POST", `threads/${first.threadId}/respond`, { requestId, behavior: "allow", always: true }, await signInAsPerson(home.url))).status).toBe(200);
    await answered(first, 1);
    await soon(() => isBusy(first)).toEqual(false);
    await askToCall(second, [runOn("desktop-d", "echo reached")]);
    await answered(second, 1);
    expect([answers()[0]!.failed, await computerCards(second), await mayOn(desk)]).toEqual([false, 0, "always"]);
    await soon(() => isBusy(second)).toEqual(false);
  });

  it.each(["supervised", "auto"] as const)("on Ask every time, asks before a bot reads or messages its thread there (mode: %s)", async (mode) => {
    const bot = await scriptedBot(`Follows ${mode}`);
    await setMode(home.url, "full");
    await askToCall(bot, [startThread(`Albums ${mode}`)]);
    await soon(() => answers().length).toEqual(1);
    const threadId = /\[thread id: ([\w-]+)\]/.exec(answers()[0]!.text)![1]!;
    await soon(async () => (await threadOf(bot)).some(({ text }) => text?.startsWith(`#Albums ${mode} on desktop-d finished`))).toEqual(true);
    await soon(() => isBusy(bot)).toEqual(false);

    await setMode(home.url, mode);
    await askToCall(bot, [
      { name: "read_thread", server: "agents", input: { thread_id: threadId }, for: PRESS },
      { name: "message_thread", server: "agents", input: { thread_id: threadId, message: "Sort the videos too" }, for: PRESS },
    ]);
    await openYourComputerCard(home.url, bot.threadId);
    expect(answers()).toEqual([]);
    await answerYourComputer(home.url, bot.threadId);
    await answered(bot, 2);
    expect([answers().map(({ failed }) => failed), await computerCards(bot)]).toEqual([[false, false], 1]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("on Always allow, every bot works there with no card", async () => {
    await setMay("always", desk);
    for (const name of ["Wes", "Xia"]) {
      const bot = await scriptedBot(name);
      await askToCall(bot, [pick("desktop-d"), click]);
      await soon(() => answers().at(-1)).toEqual(done);
      await soon(() => isBusy(bot)).toEqual(false);
      expect(await computerCards(bot)).toBe(0);
    }
  });

  it("with Full access, works on a computer on Ask every time with no card", async () => {
    const bot = await scriptedBot("Yan");
    await setMode(home.url, "full");
    await askToCall(bot, [pick("desktop-d"), click, runOn("desktop-d", "echo reached")]);
    await soon(() => answers().length).toEqual(3);
    expect(answers().slice(1)).toEqual([done, { text: expect.stringMatching(/^Ran on desktop-d: exit code 0[^]*reached/), failed: false }]);
    await soon(() => isBusy(bot)).toEqual(false);
    expect(await computerCards(bot)).toBe(0);
  });
});
