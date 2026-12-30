import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vite-plus/test";

import type { WireBot, WireMessage } from "../../../packages/shared/wire.ts";
import { setMode } from "../testing/permission-mode.ts";
import { soon } from "../testing/scripted-bots.ts";
import { answerYourComputer, openYourComputerCard, signInAsPerson } from "../testing/your-computer.ts";
import { CLICK, scratch, home, desk, type Headers, api, lines, type Bot, botOn, threadOnDesk, choose, setMay, NEVER_ON_DESK, answered, READ, openCards, computerCards, turn, endTurn, call, done, refused, threadOf, pick, click, action, actionOnDesk, livingOnDesk, runOn, clicks, isBusy, scriptedBot, PRESS, askToCall, answers, nothingLeftOver, onYourDevices } from "../testing/your-devices-rig.ts";

onYourDevices();

afterAll(nothingLeftOver);

describe("the one choice the person made for a computer, the same for every bot", { timeout: 90_000 }, () => {
  it.each(["supervised", "auto", "full"] as const)("on Never allow, gets onto that computer no way, is told which setting does it, and nothing asks (mode: %s)", async (mode) => {
    const bot = await scriptedBot(`Kept ${mode}`), message = "Look around over there", mark = join(scratch, `ran-${mode}`);
    await setMode(home.url, mode);
    await setMay("never", desk);
    const ways = [
      pick("desktop-d"),
      runOn("desktop-d", `echo reached > '${mark}'`),
      runOn("desktop-d", READ),
      { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Look around", message } },
      action("device-thread.start", { id: bot.id, threadId: bot.threadId, device: "desktop-d", message }),
      action("device-move.start", { botId: bot.id, deviceId: desk.id }),
      action("bot.create-on-device", { onDevice: desk.id, name: "Stand-in" }),
      { ...action("bot.create", { name: "Stand-in" }), input: { action: "bot.create", input: { name: "Stand-in" }, device: "desktop-d" } },
    ];
    await askToCall(bot, ways);
    await soon(() => answers()).toEqual(ways.map(() => refused(expect.stringContaining(NEVER_ON_DESK))));
    await soon(() => isBusy(bot)).toEqual(false);
    expect(existsSync(mark)).toBe(false);
    expect((await threadOf(bot)).filter(({ card }) => card)).toEqual([]);
  });

  it("on Never allow, still works on another computer the bot is told to use", async () => {
    const bot = await scriptedBot("Bea");
    await setMay("never", desk);
    await setMay("always", home);
    await askToCall(bot, [pick("desktop-d"), pick("server-a"), click]);
    await soon(() => answers().length).toEqual(3);
    expect([answers()[0], answers()[2]]).toEqual([refused(NEVER_ON_DESK), done]);
    expect([clicks(desk), clicks(home)]).toEqual([0, 1]);
  });

  it("holds a bot to Never allow from its next call on when the person sets it during a turn", async () => {
    const bot = await botOn(desk, "Quin");
    await setMay("always", desk);
    const computer = await turn(bot, "Press the button twice");
    expect(await call(computer, CLICK)).toEqual(done);
    await setMay("never", desk);
    expect(await call(computer, CLICK)).toEqual(refused(NEVER_ON_DESK));
    expect(clicks(desk)).toBe(1);
    await endTurn(bot);
  });

  it("ends a bot's thread on another device the moment that device is set to Never allow", async () => {
    const { bot } = (await api(home, "POST", "bots", { name: "Ines", greeting: false })).body;
    await setMay("always", desk);
    const there = await threadOnDesk(bot, "Work over there");
    expect((await choose(desk, there.mounted, "desktop-d")).status).toBe(200);
    expect(await call(there.mounted.computer, CLICK)).toEqual(done);
    await setMay("never", desk);
    await expect(call(there.mounted.computer, CLICK)).rejects.toThrow("unauthorized");
    await there.end();
  });

  it("says in the bot's chat which setting stopped its thread there", async () => {
    const bot = await scriptedBot("Cut short");
    await setMode(home.url, "full");
    await askToCall(bot, [
      { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Long job", message: "Work for an hour" }, for: PRESS },
      { name: "list_threads", server: "agents", input: {}, for: "Work for an hour", hold: true },
    ]);
    await answered(bot, 1);
    const threadId = /\[thread id: ([\w-]+)\]/.exec(answers()[0]!.text)![1]!;
    await soon(async () => (await api(desk, "GET", `threads/${threadId}/messages?limit=50`)).body.messages?.some(({ tool }: WireMessage) => tool?.name === "list_threads")).toEqual(true);
    await setMay("never", desk);
    await soon(async () => (await threadOf(bot)).find(({ text }) => text?.startsWith("#Long job on desktop-d failed"))?.text).toEqual(expect.stringContaining('The person set desktop-d to "Never allow" (Settings > Permissions > Computers), which stopped this thread.'));
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("ends a job a thread left running there when the computer is set to Never allow, and does not start it again after a restart", async () => {
    const bot = await scriptedBot("Leaves a job"), beats = join(scratch, "beats"), launches = join(scratch, "job-launches");
    const lineCount = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").length : 0);
    await setMode(home.url, "full");
    await askToCall(bot, [
      { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Beats", message: "Keep the beat" }, for: PRESS },
      { name: "background_job", server: "agents", input: { action: "start", label: "Beat", command: `echo up >> '${launches}'; while true; do echo beat >> '${beats}'; sleep 0.2; done` }, for: "Keep the beat" },
    ]);
    await soon(() => lineCount(beats) > 2).toEqual(true);
    await soon(async () => (await threadOf(bot)).some(({ text }) => text?.startsWith("#Beats on desktop-d finished"))).toEqual(true);
    await setMay("never", desk);
    await desk.stop();
    await desk.start();
    const saved = () => JSON.parse(readFileSync(join(desk.dataDir, "jobs.json"), "utf8")).jobs.find(({ label }: { label: string }) => label === "Beat");
    expect(saved()).toMatchObject({ state: "stopped", starts: 1 });
    expect(lineCount(launches)).toBe(2);
    await soon(async () => (await api(home, "GET", "devices")).body.devices.find(({ id }: { id: string }) => id === desk.id)?.online).toEqual(true);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("settles a screen step that waits for its own yes as refused when the computer is set to Never allow", async () => {
    const bot = await scriptedBot("Waits to press"), before = clicks(desk);
    await setMode(home.url, "supervised");
    await askToCall(bot, [pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => openCards(bot)).toEqual(["step"]);
    await setMay("never", desk);
    await soon(() => answers().length).toEqual(2);
    expect([answers()[1], await openCards(bot), clicks(desk) - before]).toEqual([refused(expect.stringContaining(NEVER_ON_DESK)), [], 0]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("does not start a finished thread on a computer on Never allow again", async () => {
    const bot = await scriptedBot("Tam");
    await setMay("always", desk);
    await askToCall(bot, [{ name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Sort the photos", message: "Sort them there" }, for: PRESS }]);
    await soon(() => answers().length).toEqual(1);
    const threadId = /\[thread id: ([\w-]+)\]/.exec(answers()[0]!.text)![1]!;
    await soon(async () => (await threadOf(bot)).some(({ text }) => text?.startsWith("#Sort the photos on desktop-d finished"))).toEqual(true);
    await soon(() => isBusy(bot)).toEqual(false);

    await setMay("never", desk);
    await soon(async () => {
      await askToCall(bot, [{ name: "message_thread", server: "agents", input: { thread_id: threadId, message: "Sort the videos too" }, for: PRESS }]);
      await soon(() => answers().length).toEqual(1);
      await soon(() => isBusy(bot)).toEqual(false);
      return answers()[0];
    }).toEqual(refused(expect.stringContaining(NEVER_ON_DESK)));
  });

  describe("threads a thread there started itself", () => {
    const onDesk = async (threadId: string): Promise<WireMessage[]> => (await api(desk, "GET", `threads/${threadId}/messages?limit=50`)).body.messages;
    const own = (name: string, input: object) => ({ name, server: "agents", input, for: PRESS });
    async function threadWithHelper(bot: Bot, title: string, helperStep: object = {}): Promise<{ worker: string; helper: string }> {
      await setMode(home.url, "full");
      const said = `Get help with ${title}`;
      await askToCall(bot, [
        own("start_thread", { device: "desktop-d", title, message: said }),
        { name: "start_thread", server: "agents", input: { title: `Helper of ${title}`, message: `Sort ${title}` }, for: said },
        { name: "list_threads", server: "agents", input: {}, for: `Sort ${title}`, ...helperStep },
      ]);
      const ids = () => answers().flatMap(({ text }) => /\[thread id: ([\w-]+)\]/.exec(text)?.[1] ?? []);
      const known = async () => {
        const found = [...new Set(ids())], rows = await Promise.all(found.map(onDesk));
        return { worker: found.find((_, at) => rows[at]!.some(({ text }) => text?.includes(said))), helper: found.find((_, at) => rows[at]!.some(({ text }) => text?.includes(`Sort ${title}`))) };
      };
      await soon(async () => Object.values(await known()).every(Boolean)).toEqual(true);
      return await known() as { worker: string; helper: string };
    }
    const settled = async (bot: Bot, title: string) => {
      await soon(async () => (await threadOf(bot)).some(({ text }) => text?.startsWith(`#${title} on desktop-d finished`))).toEqual(true);
      await soon(() => isBusy(bot)).toEqual(false);
    };

    it.each(["supervised", "auto", "full"] as const)("asks on Ask every time before a bot reads or messages one, and refuses both on Never allow (mode: %s)", async (mode) => {
      const bot = await scriptedBot(`Reaches deep ${mode}`), title = `Slides ${mode}`;
      const { helper } = await threadWithHelper(bot, title);
      await settled(bot, title);
      const steps = [own("read_thread", { thread_id: helper }), own("message_thread", { thread_id: helper, message: "Sort the videos too" })];

      await setMode(home.url, mode);
      await askToCall(bot, steps);
      if (mode !== "full") {
        await openYourComputerCard(home.url, bot.threadId);
        expect(answers()).toEqual([]);
        await answerYourComputer(home.url, bot.threadId);
      }
      await answered(bot, 2);
      expect([answers().map(({ failed }) => failed), await computerCards(bot)]).toEqual([[false, false], mode === "full" ? 0 : 1]);
      await soon(() => isBusy(bot)).toEqual(false);

      await setMay("never", desk);
      await askToCall(bot, steps);
      await answered(bot, 2);
      expect(answers()).toEqual(steps.map(() => refused(expect.stringContaining(NEVER_ON_DESK))));
      await soon(() => isBusy(bot)).toEqual(false);
    });

    it.each(["supervised", "auto", "full"] as const)("are kept from an Action that names only the thread, on Never allow (mode: %s)", async (mode) => {
      const bot = await scriptedBot(`Names no computer ${mode}`), title = `Letters ${mode}`;
      const { worker, helper } = await threadWithHelper(bot, title);
      await settled(bot, title);
      await soon(async () => (await Promise.all([worker, helper].map((id) => api(home, "GET", `threads/${id}/messages?limit=1`)))).map(({ status }) => status)).toEqual([200, 200]);

      await setMode(home.url, mode);
      await setMay("never", desk);
      await askToCall(bot, [action("thread.messages", { id: worker }), action("thread.messages", { id: helper }), action("thread.export", { id: worker }), action("thread.set-title", { id: bot.id, threadId: worker, title: "Renamed" })]);
      await answered(bot, 4);
      expect(answers()).toEqual([1, 2, 3, 4].map(() => refused(expect.stringContaining(NEVER_ON_DESK))));
      await soon(() => isBusy(bot)).toEqual(false);
    });

    it("are left out of a bot's search of every chat on Never allow, and on Ask every time until the person said yes in that chat", async () => {
      const bot = await scriptedBot("Searches"), title = "Marmalade";
      const { worker } = await threadWithHelper(bot, title);
      await settled(bot, title);
      const search = async () => {
        await askToCall(bot, [action("search", { q: "Get help with Marmalade" })]);
        await answered(bot, 1);
        await soon(() => isBusy(bot)).toEqual(false);
        return { failed: answers()[0]!.failed, found: answers()[0]!.text.includes(worker), cards: await openCards(bot) };
      };
      await soon(search).toEqual({ failed: false, found: true, cards: [] });
      await setMode(home.url, "auto");
      expect(await search()).toEqual({ failed: false, found: false, cards: [] });
      await askToCall(bot, [own("run_command", { device: "desktop-d", command: READ })]);
      await answerYourComputer(home.url, bot.threadId);
      await answered(bot, 1);
      await soon(() => isBusy(bot)).toEqual(false);
      expect(await search()).toEqual({ failed: false, found: true, cards: [] });
      await setMay("never", desk);
      expect(await search()).toEqual({ failed: false, found: false, cards: [] });
    });

    it("do not wake one with a wait that ends once the computer is on Never allow", async () => {
      const bot = await scriptedBot("Waits there"), title = "Late photos", file = join(scratch, "photos-are-in");
      const { helper } = await threadWithHelper(bot, title, { name: "wait_until", input: { label: "the photos", kind: "file_exists", path: file, follow_up: "Sort the photos that came in" } });
      await settled(bot, title);
      await soon(async () => (await api(desk, "GET", "waits")).body.waits?.some((wait: { threadId: string }) => wait.threadId === helper)).toEqual(true);

      await setMay("never", desk);
      writeFileSync(file, "");
      const followUp = async () => (await api(desk, "GET", "routines")).body.runs.find((run: { prompt: string }) => run.prompt.includes("Sort the photos that came in"));
      await soon(async () => (await followUp())?.status).toEqual("failed");
      const { threadId } = await followUp();
      await soon(async () => (await onDesk(threadId)).some(({ text }) => text?.includes('The person set desktop-d to "Never allow"'))).toEqual(true);
      expect((await onDesk(threadId)).some(({ text }) => text?.includes("Sort the photos that came in"))).toBe(false);
    });

    it("do not start it again with their result once the computer is on Never allow", async () => {
      const bot = await scriptedBot("Outlives"), title = "Old slides";
      const { worker, helper } = await threadWithHelper(bot, title, { hold: true });
      await soon(async () => (await onDesk(worker)).some(({ role, kind }) => role === "bot" && kind === "text")).toEqual(true);
      const replies = async () => (await onDesk(worker)).filter(({ role, kind }) => role === "bot" && kind === "text").length;
      const before = await replies();

      await setMay("never", desk);
      expect((await api(desk, "POST", `bots/${bot.id}/messages`, { threadId: helper, text: "Finish now" }, await signInAsPerson(desk.url))).status).toBe(202);
      await soon(async () => (await onDesk(worker)).some(({ tool }) => tool?.name.includes('The person set desktop-d to "Never allow"'))).toEqual(true);
      expect(await replies()).toBe(before);
    });
  });

  it("asks which computer is meant when two have the same name, and works on neither", async () => {
    const bot = await scriptedBot("Which one");
    const rename = async (name: string) => expect((await api(home, "PATCH", `devices/${home.id}`, { name }, await signInAsPerson(home.url))).status).toBe(200);
    await setMode(home.url, "full");
    await rename("desktop-d");
    try {
      await askToCall(bot, [runOn("desktop-d", "echo reached"), pick("desktop-d"), actionOnDesk("thread.messages", { id: bot.threadId })]);
      await answered(bot, 3);
      expect(answers()).toEqual([1, 2, 3].map(() => refused(expect.stringContaining('The person has 2 computers named "desktop-d". Ask them which one they mean'))));
      await soon(() => isBusy(bot)).toEqual(false);
    } finally {
      await rename("server-a");
    }
  });

  it("on Ask every time, asks before a bot that lives there is brought here, and a no leaves it there", async () => {
    const [bot, resident] = [await scriptedBot("Brings home"), await livingOnDesk("Stays put")];
    await soon(async () => (await api(home, "GET", `threads/${resident.threadId}/messages?limit=1`)).status).toEqual(200);
    await askToCall(bot, [action("device-move.start", { botId: resident.id, deviceId: home.id })]);
    await answerYourComputer(home.url, bot.threadId, "deny");
    await soon(() => answers().length).toEqual(1);
    expect(answers()[0]!.failed).toBe(true);
    expect(((await api(desk, "GET", "bots?messages=0")).body.bots as WireBot[]).some(({ id, movedTo }) => id === resident.id && !movedTo)).toBe(true);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("on Never allow, the person can still start a thread there or move a bot there themselves", async () => {
    const { bot } = (await api(home, "POST", "bots", { name: "Oda", greeting: false })).body;
    await setMay("never", desk);
    const start = (headers?: Headers) => api(home, "POST", `bots/${bot.id}/device-threads`, { device: desk.id, threadId: bot.threadId, message: "Sort the photos there" }, headers);
    const plan = (headers?: Headers) => api(home, "GET", `device-moves/${bot.id}/plan?deviceId=${desk.id}`, undefined, headers);
    const no = { status: 403, body: { error: expect.stringContaining(NEVER_ON_DESK) } };
    expect([await start(), await plan()]).toEqual([no, no]);
    const person = await signInAsPerson(home.url);
    expect([(await start(person)).status, (await plan(person)).status]).toEqual([201, 200]);
  });

  describe("a thread there that has not begun yet", () => {
    const rowsOnDesk = async (threadId: string): Promise<WireMessage[]> => (await api(desk, "GET", `threads/${threadId}/messages?limit=50`)).body.messages;
    const answeredThere = async (threadId: string) => (await rowsOnDesk(threadId)).some(({ role, kind }) => role === "bot" && kind === "text");
    const deskConfig = async (config: object) => expect((await api(desk, "PATCH", "config", config)).status).toBe(200);
    const threadsAtOnce = (maxConcurrentPerBot: number) => deskConfig({ threads: { maxConcurrentPerBot } });
    const startedByPerson = async (bot: Bot, message: string): Promise<{ threadId: string; state: string }> => {
      const { status, body } = await api(home, "POST", `bots/${bot.id}/device-threads`, { device: desk.id, threadId: bot.threadId, message }, await signInAsPerson(home.url));
      expect(status, JSON.stringify(body)).toBe(201);
      return body;
    };

    it("still starts on Never allow when the person started it and it waited for its turn", async () => {
      const { bot } = (await api(home, "POST", "bots", { name: "Waits in line", greeting: false })).body;
      await setMay("never", desk);
      await threadsAtOnce(1);
      try {
        const first = await threadOnDesk(bot, "Sort the first box");
        const second = await startedByPerson(bot, "Sort the second box");
        expect(second.state).toBe("queued");
        await first.end();
        await soon(() => answeredThere(second.threadId)).toEqual(true);
        expect((await api(desk, "POST", `bots/${bot.id}/interrupt`, { threadId: second.threadId })).status).toBeLessThan(300);
      } finally {
        await threadsAtOnce(4);
      }
    });

    it("does not start when a bot started it and the computer was set to Never allow while it waited", async () => {
      const bot = await scriptedBot("Hands work over");
      await setMode(home.url, "full");
      await setMay("always", desk);
      await threadsAtOnce(1);
      try {
        await askToCall(bot, [
          { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "First box", message: "Hold the first box" }, for: PRESS },
          { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Next box", message: "Hold the next box" }, for: PRESS },
          { name: "list_threads", server: "agents", input: {}, for: "Hold the", hold: true },
        ]);
        await soon(() => answers().length).toEqual(2);
        const next = /\[thread id: ([\w-]+)\]/.exec(answers()[1]!.text)![1]!;
        await setMay("never", desk);
        await soon(async () => (await rowsOnDesk(next)).some(({ text, tool }) => (tool?.name ?? text)?.includes('The person set desktop-d to "Never allow"'))).toEqual(true);
        expect((await rowsOnDesk(next)).some(({ tool }) => tool?.name === "list_threads")).toBe(false);
      } finally {
        await threadsAtOnce(4);
      }
    });

    it("goes on by itself on Never allow when the person started it: after a restart, and after a wait it set", async () => {
      const bot = await scriptedBot("Own errand"), file = join(scratch, "parcel-is-in");
      await setMay("never", desk);
      writeFileSync(join(scratch, "calls.json"), JSON.stringify([
        { name: "wait_until", server: "agents", input: { label: "the parcel", kind: "file_exists", path: file, follow_up: "Unpack the parcel" }, for: "Watch for the parcel" },
        { name: "list_threads", server: "agents", input: {}, for: "Watch for the parcel", hold: true },
      ]));
      const { threadId } = await startedByPerson(bot, "Watch for the parcel");
      await soon(async () => (await api(desk, "GET", "waits")).body.waits?.some((wait: { threadId: string }) => wait.threadId === threadId)).toEqual(true);
      writeFileSync(join(scratch, "calls.json"), "[]");
      await desk.stop();
      await desk.start();
      await soon(() => answeredThere(threadId)).toEqual(true);

      writeFileSync(file, "");
      const afterTheWait = async () => {
        const rows = await rowsOnDesk(threadId), woken = rows.findIndex(({ role, text }) => role === "user" && text?.includes("[Wait finished: the parcel] Unpack the parcel"));
        return woken < 0 ? rows.map(({ role, kind, text }) => [role, kind, text]) : rows.slice(woken + 1).some(({ role, kind }) => role === "bot" && kind === "text");
      };
      await soon(afterTheWait).toEqual(true);
      expect((await rowsOnDesk(threadId)).some(({ text, tool }) => (tool?.name ?? text)?.includes(NEVER_ON_DESK))).toBe(false);
      await soon(async () => (await api(home, "GET", "devices")).body.devices.find(({ id }: { id: string }) => id === desk.id)?.online).toEqual(true);
    });

    it.each(["read-only", "supervised"])("works with the bot's own rights when the person started it, also after a bot with fewer rights wrote to it (%s)", async (approvals) => {
      const writer = await scriptedBot(`Has fewer rights ${approvals}`), bot = await scriptedBot(`Is written to ${approvals}`), person = await signInAsPerson(home.url);
      await setMode(home.url, "full");
      await setMode(desk.url, "full");
      expect((await api(home, "PATCH", `bots/${writer.id}`, { approvals }, person)).status).toBe(200);
      await askToCall(writer, [{ name: "message_bot", server: "agents", input: { bot: bot.id, message: "Look at the list", act: true }, for: PRESS }]);
      await answered(writer, 1);
      await soon(async () => (await threadOf(bot)).some(({ role, kind }) => role === "bot" && kind === "text")).toEqual(true);
      await soon(() => isBusy(bot)).toEqual(false);
      const written = (await threadOf(bot)).find(({ peerAsk }) => peerAsk);
      writeFileSync(join(scratch, "calls.json"), JSON.stringify([{ name: "background_job", server: "agents", input: { action: "start", label: "Sort", command: "true" }, for: "Sort my box" }]));
      rmSync(join(scratch, "results.jsonl"), { force: true });
      const { threadId } = await startedByPerson(bot, "Sort my box");
      await soon(() => answers().length).toEqual(1);
      const [first] = await rowsOnDesk(threadId);
      expect({ written: written?.peerAsk?.level, thread: first?.peerAsk?.level, answer: answers()[0] }).toEqual({ written: approvals, thread: undefined, answer: { failed: false, text: expect.any(String) } });
    });

    async function startOnFailingEngine(name: string): Promise<{ bot: Bot; threadId: string; failNow(): void }> {
      const { bot } = (await api(home, "POST", "bots", { name, greeting: false })).body;
      expect((await api(home, "PATCH", `bots/${bot.id}`, { modelSelection: { instanceId: "failing", model: "fixture/fails" } })).status).toBe(200);
      const [gate, tried] = [join(scratch, "failure-gate"), join(scratch, "failing.jsonl")];
      for (const file of [gate, tried]) rmSync(file, { force: true });
      writeFileSync(join(scratch, "failure.json"), JSON.stringify({ code: -32603, message: "Internal error", data: { details: "Upstream connection timed out" } }));
      writeFileSync(join(scratch, "calls.json"), "[]");
      const { threadId } = await startedByPerson(bot, `Sort the box of ${name}`);
      await soon(() => lines(tried).some(({ method, cwd }) => method === "session/new" && cwd.includes(threadId))).toEqual(true);
      return { bot, threadId, failNow: () => writeFileSync(gate, "") };
    }

    it("goes on with the backup engine only when the person started it on Never allow, not when that was set since", async () => {
      await deskConfig({ automaticRecovery: { enabled: true, backup: { instanceId: "scripted", model: "claude-sonnet-5" } } });
      try {
        await setMay("never", desk);
        const allowed = await startOnFailingEngine("Kim");
        allowed.failNow();
        await soon(() => answeredThere(allowed.threadId)).toEqual(true);

        await setMay("always", desk);
        const stopped = await startOnFailingEngine("Lou");
        await setMay("never", desk);
        stopped.failNow();
        await soon(async () => (await threadOf(stopped.bot)).some(({ text }) => text?.startsWith("#Sort the box of Lou on desktop-d failed"))).toEqual(true);
        expect(await answeredThere(stopped.threadId)).toBe(false);
      } finally {
        await deskConfig({ automaticRecovery: { enabled: false } });
      }
    });
  });

  it("leaves a bot's commands on the computer it lives on alone, whatever that computer is set to", async () => {
    const bot = await scriptedBot("Quinn");
    await setMay("never", home);
    await askToCall(bot, [runOn("server-a", "echo reached")]);
    await soon(() => answers()).toEqual([{ text: expect.stringMatching(/^Ran on server-a: exit code 0[^]*reached/), failed: false }]);
    await soon(() => isBusy(bot)).toEqual(false);
    expect(await computerCards(bot)).toBe(0);
  });

  it("takes a change only from a person, and keeps it on that computer", async () => {
    const set = (may: string, headers?: Headers) => api(home, "PUT", `computer-use/${desk.id}`, { may }, headers);
    expect(await set("always")).toEqual({ status: 403, body: { error: "Only a person can change what bots may do on a computer." } });
    expect((await set("never", await signInAsPerson(home.url))).body).toEqual({ unavailable: null, may: "never" });
    expect((await api(desk, "GET", `computer-use/${desk.id}`)).body.may).toBe("never");
  });
});
