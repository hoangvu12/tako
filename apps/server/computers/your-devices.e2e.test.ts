import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { MASCOT_INK } from "../../../packages/shared/bot-colors.ts";
import { COMPUTER_PURCHASE_REFUSAL } from "../purchase-gate.ts";
import { askMountedComputer } from "../testing/mounted-computer.ts";
import { agentsEnv } from "../testing/mounted-mcp.ts";
import { setMode } from "../testing/permission-mode.ts";
import { soon } from "../testing/scripted-bots.ts";
import { openSse } from "../testing/sse.ts";
import { answerYourComputer, openYourComputerCard, signInAsPerson } from "../testing/your-computer.ts";
import { CLICK, WAIT, SYSTEM, STILL_ASKING, home, desk, api, app, asked, tools, shown, keptSessions, stopBots, botHere, botOn, mountedOn, mountedFor, choose, setMay, answered, computerCards, turn, endTurn, call, done, refused, troubles, threadOf, pick, click, runOn, answerOf, clicks, isBusy, scriptedBot, askToCall, answers, using, onYourDevices } from "../testing/your-devices-rig.ts";

onYourDevices();

describe("a bot that chooses its computer", { timeout: 90_000 }, () => {
  it("sees the person's devices, picks one by name, and does the work there in the same turn once the person allowed it", async () => {
    const bot = await scriptedBot("Mia");
    await askToCall(bot, [click, pick(), pick("Desktop-D"), click]);
    await openYourComputerCard(home.url, bot.threadId);
    expect(answers()[0]).toEqual(refused('No computer is picked, so nothing ran. Pick one with select_computer first: "server-a", "desktop-d".'));
    const [listed, picked] = answers().slice(1).map(({ text }) => answerOf(text));
    const device = { kind: "device", system: SYSTEM, whose: "the person's own, with their apps, files and sign-ins", state: "on", permission: "Tako asks the person before your first action there in this chat" };
    expect(listed).toMatchObject({ computers: [{ ...device, name: "server-a" }, { ...device, name: "desktop-d" }], chosenComputer: null });
    expect(picked).toMatchObject({ status: "ready", computer: "desktop-d" });
    expect(answers()[2]!.text).toContain("Everything you do on screen happens on desktop-d");
    expect(asked(desk)).toEqual([]);

    await answerYourComputer(home.url, bot.threadId);
    await soon(() => answers()[3]).toEqual(done);
    await soon(() => tools(desk)).toEqual(["desktop_session_start", "desktop_click", "desktop_get", "desktop_session_end"]);
    await soon(() => isBusy(bot)).toEqual(false);
    expect([answers().length, tools(home)]).toEqual([4, []]);
  });

  it("goes on from one device to the next and back in one turn, asking once for each, and stays on the last one", async () => {
    const bot = await scriptedBot("Tui");
    await askToCall(bot, [pick("desktop-d"), click, pick("server-a"), click, pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => clicks(desk)).toEqual(1);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => answers().length).toEqual(6);
    expect([1, 3, 5].map((at) => answers()[at])).toEqual([done, done, done]);
    expect([clicks(desk), clicks(home)]).toEqual([2, 1]);

    await soon(() => isBusy(bot)).toEqual(false);
    await askToCall(bot, [click]);
    await soon(answers).toEqual([done]);
    expect([clicks(desk), clicks(home)]).toEqual([3, 1]);
  });

  it("asks for a sign-in on the computer it picked during the turn, by that computer's name", async () => {
    const bot = await scriptedBot("Ivo");
    await setMay("always", desk);
    await askToCall(bot, [pick("desktop-d"), click, { name: "request_sign_in", server: "agents", input: { site: "https://example.com/login", reason: "The invoices are behind it." } }]);
    await soon(async () => (await threadOf(bot)).find(({ kind }) => kind === "signin")?.signIn)
      .toEqual(expect.objectContaining({ site: "example.com", place: "local", computer: { deviceId: desk.id, name: "desktop-d" } }));
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("can't pick one nobody has", async () => {
    const bot = await scriptedBot("Noa");
    await askToCall(bot, [pick("Attic"), click]);
    await soon(answers).toEqual([
      refused("No computer has that name. The person's computers: server-a, desktop-d."),
      refused('No computer is picked, so nothing ran. Pick one with select_computer first: "server-a", "desktop-d".'),
    ]);
    expect(clicks(desk)).toBe(0);
  });

  it("ends the script it runs when it picks another computer", async () => {
    const bot = await botOn(desk, "Sol");
    await setMay("always", desk, home);
    const mounted = await mountedFor(bot, "Go through both lists");
    const script = call(mounted.computer, { name: "run_script", arguments: { script: `
      await desktop("click", { ref_id: "@s1:e1" });
      try { await desktop("wait", {}); } catch {}
      await desktop("click", { ref_id: "@s1:e2" });` } });
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    expect((await choose(home, mounted, "server-a")).body).toMatchObject({ status: "ready", computer: "server-a" });
    expect(await script).toMatchObject({ failed: true });
    expect([clicks(desk), clicks(home)]).toEqual([1, 0]);
    expect(await call(mounted.computer, CLICK)).toEqual(done);
    expect(clicks(home)).toBe(1);
    await endTurn(bot);
  });

});

describe("a bot on a device that picks a computer of its own", { timeout: 90_000 }, () => {
  let studio: string;
  beforeAll(async () => {
    const secret = `-----BEGIN OPENSSH PRIVATE KEY-----\n${randomBytes(48).toString("base64")}\n-----END OPENSSH PRIVATE KEY-----`;
    const added = await api(home, "POST", "computers", { name: "Studio box", address: "tako@127.0.0.1:1", secret });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    studio = added.body.computer.id;
  });
  afterAll(async () => { await api(home, "DELETE", `computers/${studio}`); });

  it("moves there in the same turn after the person said no, and the no still counts when it comes back", async () => {
    const bot = await scriptedBot("Rio");
    await askToCall(bot, [pick("desktop-d"), click, pick("Studio box"), click, pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId, "deny");
    await soon(() => answers().length).toEqual(6);
    const no = refused("The person said no to using this computer, so nothing ran.");
    expect([answers()[1], answers()[5]]).toEqual([no, no]);
    expect(answerOf(answers()[2]!.text)).toMatchObject({ status: "ready", computer: "Studio box" });
    expect(answers()[3]).toEqual(refused(expect.stringContaining("Docker on Studio box can't be reached")));
    expect(asked(desk)).toEqual([]);
  });
});

describe("a bot on one of the person's devices", { timeout: 90_000 }, () => {
  it("works there once the person allowed it, shown by the app there, and leaves nothing behind", async () => {
    const bot = await botOn(desk, "Ada");
    const computer = await turn(bot, "Press the button on my computer");
    const { result } = await askMountedComputer(computer, "tools/list");
    expect(result.tools.map(({ name }: { name: string }) => name)).toEqual(["control", "desktop_observe", "desktop_act"]);

    const first = call(computer, CLICK);
    await openYourComputerCard(home.url, bot.threadId);
    expect([asked(desk), shown(desk)]).toEqual([[], []]);
    await answerYourComputer(home.url, bot.threadId);
    expect(await first).toEqual(done);
    expect(await call(computer, { name: "desktop_act", arguments: { command: "hover", ref_id: "@s1:e2" } })).toEqual(done);

    const color = MASCOT_INK[bot.color];
    expect(asked(desk)).toEqual([
      { tool: "desktop_session_start", arguments: { name: `tako-${desk.id}`, no_trace: true } },
      { tool: "desktop_click", arguments: { ref_id: "@s1:e1" } },
      { tool: "desktop_get", arguments: { ref_id: "@s1:e1", property: "bounds", timeout_ms: 500 } },
      { tool: "desktop_hover", arguments: { ref_id: "@s1:e2" } },
      { tool: "desktop_get", arguments: { ref_id: "@s1:e2", property: "bounds", timeout_ms: 500 } },
    ]);
    expect(asked(home)).toEqual([]);
    const begin = { call: expect.any(String), chat: bot.threadId, turn: expect.any(String), bot: { id: bot.id, name: "Ada", color }, real: false, targets: [] };
    const at = { call: expect.any(String), x: 120, y: 210 };
    expect(shown(desk)).toEqual([
      { begin }, { point: { ...at, phase: "click" } }, { end: { call: expect.any(String), stays: false } },
      { begin }, { point: { ...at, phase: "move" } }, { end: { call: expect.any(String), stays: true } },
    ]);
    expect(await using(bot)).toEqual({ deviceId: desk.id, name: "desktop-d", watch: "screen" });

    await endTurn(bot);
    await soon(() => shown(desk).at(-1)).toEqual({ done: { chat: bot.threadId } });
    await soon(() => keptSessions(desk)).toEqual([]);
    expect(await using(bot)).toBeNull();
  });

  it("shows the person at home where on that computer's screen it presses", async () => {
    const bot = await botOn(desk, "Mai");
    const computer = await turn(bot, "Press the button there");
    const live = await openSse(`${home.url}/api/events`);
    try {
      const press = call(computer, { name: "desktop_act", arguments: { command: "mouse-click", window_id: "w-1", window_xy: "30,40" } });
      await answerYourComputer(home.url, bot.threadId);
      expect(await press).toEqual(done);
      expect(await live.until((frame) => frame.kind === "computer-pointer")).toMatchObject({ botId: bot.id, threadId: bot.threadId, x: 30, y: 40, phase: "click", screen: { deviceId: desk.id, display: "1" } });
    } finally { live.close(); }
    await endTurn(bot);
  });

  it("stops at the person's Stop there, a script in its steps too, and asks again in the next turn", async () => {
    const bot = await botOn(desk, "Bo");
    const computer = await turn(bot, "Go through the list on my computer");
    const script = call(computer, { name: "run_script", arguments: { script: `
      await desktop("click", { ref_id: "@s1:e1" });
      try { await desktop("wait", {}); } catch {}
      await desktop("click", { ref_id: "@s1:e2" });` } });
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    stopBots(desk, "pressed");
    const stopped = "The person stopped you on desktop-d. Nothing more runs there in this turn.";
    expect((await script).text).toContain(stopped);
    expect(await call(computer, CLICK)).toEqual(refused(stopped));
    await soon(() => tools(desk)).toEqual(["desktop_session_start", "desktop_click", "desktop_get", "desktop_wait", "cancelled desktop_wait", "desktop_session_end"]);

    await endTurn(bot);
    const next = call(await turn(bot, "Carry on with the list"), CLICK);
    await answerYourComputer(home.url, bot.threadId, "deny");
    expect(await next).toEqual(refused("The person said no to using this computer, so nothing ran."));
    expect(tools(desk)).toHaveLength(6);
    await endTurn(bot);
  });

  it("leaves the last step of a purchase to the person, in a script too", async () => {
    const bot = await botOn(desk, "Lin");
    await setMode(home.url, "supervised");
    const computer = await turn(bot, "Order the kettle on my computer");
    const find = call(computer, { name: "desktop_observe", arguments: { command: "find", name: "Place your order" } });
    await answerYourComputer(home.url, bot.threadId);
    expect((await find).text).toContain("Place your order");
    expect(await call(computer, CLICK)).toEqual(refused(COMPUTER_PURCHASE_REFUSAL));
    const script = await call(computer, { name: "run_script", arguments: { script: `
      const { match } = await desktop("find", { name: "Place your order" });
      try { await desktop("click", { ref_id: match.ref_id }); } catch {}
      await desktop("press", { combo: "tab" });` } });
    expect(script).toMatchObject({ failed: true, text: expect.stringContaining(COMPUTER_PURCHASE_REFUSAL) });
    expect(tools(desk).slice(1)).toEqual(["desktop_find", "desktop_find"]);
    await endTurn(bot);
  });

  it("takes the last step of a purchase once after the person confirmed it", async () => {
    const bot = await botOn(desk, "Pia");
    await setMode(home.url, "supervised");
    const { computer, agents } = await mountedFor(bot, "Order one kettle on my computer");
    const find = call(computer, { name: "desktop_observe", arguments: { command: "find", name: "Place your order" } });
    await answerYourComputer(home.url, bot.threadId);
    expect((await find).text).toContain("Place your order");

    const summary = { merchant: "Shop", items: [{ name: "Kettle", quantity: 1, price: "$45.00" }], total: "$45.00", payment_method: "Visa ending 4242" };
    const confirmed = api(home, "POST", "internal/purchase/confirm", { summary }, { authorization: `Bearer ${agentsEnv(agents).TAKO_COMMS_TOKEN}` });
    const waiting = async () => (await threadOf(bot)).find(({ card }) => card?.purchase && !card.answered)?.card;
    await soon(async () => Boolean(await waiting())).toEqual(true);
    expect((await api(home, "POST", `threads/${bot.threadId}/respond`, { requestId: (await waiting())!.requestId, behavior: "allow" }, await signInAsPerson(home.url))).status).toBe(200);
    expect((await confirmed).status).toBe(200);

    expect(await call(computer, CLICK)).toEqual(done);
    expect(await call(computer, CLICK)).toEqual(refused(COMPUTER_PURCHASE_REFUSAL));
    expect(clicks(desk)).toBe(1);
    await endTurn(bot);
  });

  it("hears that the person hasn't answered yet when its script ends first", async () => {
    const bot = await botOn(desk, "Kit");
    const computer = await turn(bot, "Sort the photos on my computer");
    const script = { name: "run_script", arguments: { script: `await desktop("click", { ref_id: "@s1:e1" });`, timeout_ms: 1_000 } };
    expect(await call(computer, script)).toEqual(refused(`${STILL_ASKING}\nSteps:\n1. desktop click: refused`));
    expect(asked(desk)).toEqual([]);
    const click = call(computer, CLICK);
    await answerYourComputer(home.url, bot.threadId);
    expect(await click).toEqual(done);
    await endTurn(bot);
  });

  it.each([
    ["Jo", "pressed", "stopped", "The person stopped you on this computer"],
    ["Kim", "used", "interrupted", "You were stopped because the person used the mouse or keyboard on this computer"],
    ["Lee", "locked", "locked", "You were stopped because this computer was locked"],
  ] as const)("says in the chat, once, why it was stopped there during a call (%s: %s)", async (name, why, state, told) => {
    const bot = await botOn(desk, name);
    const computer = await turn(bot, `Wait for ${name}'s scan on my computer`);
    const waiting = call(computer, WAIT);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    stopBots(desk, why);
    expect(await waiting).toEqual(refused(`${told} during this call. Part of it may have happened. Nothing more runs there in this turn.`));
    const line = { kind: "computer", state, name: "desktop-d" };
    expect(await troubles(bot)).toEqual([line]);
    await call(computer, CLICK);
    expect(await troubles(bot)).toEqual([line]);
    await endTurn(bot);
  });

  it("has to say which window a key press or a change of a window is for", async () => {
    const bot = await botOn(desk, "Mo");
    const computer = await turn(bot, "Save the letter on my computer");
    const act = (input: object) => call(computer, { name: "desktop_act", arguments: input });
    for (const command of [{ command: "press", combo: "ctrl+s" }, { command: "press", combo: "ctrl+s", headed: true }, { command: "maximize" }]) {
      expect(await act(command)).toEqual(refused(expect.stringContaining("needs window_id or app")));
    }
    expect([asked(desk), shown(desk)]).toEqual([[], []]);
    const saved = act({ command: "press", combo: "ctrl+s", window_id: "w-1" });
    await answerYourComputer(home.url, bot.threadId);
    expect(await saved).toEqual(done);
    expect(tools(desk).at(-1)).toBe("desktop_press");
    await endTurn(bot);
  });

  it("may read the app's own windows there but not press or type in them", async () => {
    const bot = await botOn(desk, "Pia");
    const computer = await turn(bot, "Answer the question in the other chat for me");
    const act = (input: object) => call(computer, { name: "desktop_act", arguments: input });
    const read = call(computer, { name: "desktop_observe", arguments: { command: "find", name: "Allow" } });
    await answerYourComputer(home.url, bot.threadId);
    await read;
    const keptOut = refused(expect.stringContaining("one of Tako's own windows, where only the person presses and types"));
    for (const command of [
      { command: "click", ref_id: "@app:e1" }, { command: "drag", from: "@s1:e1", to: "@app:e1", headed: true },
      { command: "press", combo: "return", window_id: "w-7" }, { command: "mouse-click", window_id: "w-7", window_xy: "5,5" },
    ]) expect(await act(command)).toEqual(keptOut);
    for (const window of [{ app: "Tako" }, { window_id: "w-+7" }]) expect(await act({ command: "press", combo: "return", ...window })).toEqual(refused(expect.stringContaining("needs the window_id")));
    expect(tools(desk).at(-1)).toBe("desktop_find");
    expect((await call(computer, { name: "desktop_observe", arguments: { command: "get", ref_id: "@app:e1", property: "text" } })).failed).toBe(false);

    writeFileSync(app(desk, "keeps-bots-out"), "");
    expect(await act({ command: "mouse-click", xy: "640,520", headed: true })).toEqual(keptOut);
    rmSync(app(desk, "keeps-bots-out"));
    expect(await act({ command: "press", combo: "return", window_id: "w-1" })).toEqual(done);
    await endTurn(bot);
  });

  it("ends what it is doing there when its turn is stopped at home", async () => {
    const bot = await botOn(desk, "Cy");
    const computer = await turn(bot, "Wait for the download on my computer");
    const waiting = call(computer, WAIT).catch(() => null);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    await endTurn(bot);
    await waiting;
    await soon(() => tools(desk).slice(-2)).toEqual(["cancelled desktop_wait", "desktop_session_end"]);
    await soon(() => shown(desk).map((told) => Object.keys(told)[0])).toEqual(["begin", "end", "done"]);
  });

  it("attaches a file it saved there in this turn, and no other file of the person's", async () => {
    const bot = await botOn(desk, "Ira");
    const mounted = await mountedFor(bot, "Send me the report from my computer");
    // Both servers read one disk here. The home never attaches from its own data folder, so these can only come from the other one.
    const file = (folder: string, name: string) => {
      const path = join(home.dataDir, folder, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `what ${name} says`);
      return path;
    };
    const report = file("Documents", "Báo cáo 100%.txt"), older = file("Documents", "older.txt"), hidden = file(".private", "key.txt");
    utimesSync(older, new Date(), new Date(Date.now() - 3_600_000));
    const { TAKO_HARNESS_URL, TAKO_COMMS_TOKEN } = agentsEnv(mounted.agents);
    const attach = async (path: string) => {
      const response = await fetch(`${TAKO_HARNESS_URL}/api/internal/attach-file`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TAKO_COMMS_TOKEN}` }, body: JSON.stringify({ path: pathToFileURL(path).href }) });
      return await response.json() as { name?: string; error?: string };
    };
    expect((await attach(report)).error).toContain("can't be attached");
    const click = call(mounted.computer, CLICK);
    await answerYourComputer(home.url, bot.threadId);
    await click;
    expect(await attach(report)).toMatchObject({ name: "Báo cáo 100%.txt" });
    const [sent] = (await threadOf(bot)).flatMap(({ attachments = [] }) => attachments);
    expect(readFileSync(sent!.path, "utf8")).toBe("what Báo cáo 100%.txt says");
    expect((await attach(older)).error).toContain("was not saved during this turn");
    expect((await attach(hidden)).error).toContain("files in hidden folders");
    stopBots(desk, "pressed");
    await soon(() => tools(desk).at(-1)).toEqual("desktop_session_end");
    expect((await attach(report)).error).toBe("The person doesn't let you use that computer now, so no file came from it.");
    await endTurn(bot);
  });

  it("shows no more pictures of a computer from the moment its setting no longer allows it there", async () => {
    const bot = await botOn(desk, "Ivy");
    await setMay("always", desk);
    const mounted = await mountedFor(bot, "Press the button and show me");
    expect(await call(mounted.computer, CLICK)).toEqual(done);
    const headers = await signInAsPerson(home.url);
    const picture = async () => (await api(home, "POST", `bots/${bot.id}/computer-use/picture?threadId=${bot.threadId}`, {}, headers)).body.picture;
    expect(await picture()).toMatch(/^data:image\/jpeg;base64,/);
    await setMay("never", desk);
    const before = asked(desk).length;
    expect(await picture()).toBeNull();
    expect(asked(desk)).toHaveLength(before);
    await endTurn(bot);
  });

  it("is told that a locked computer can't be used, without a question to the person", async () => {
    const bot = await botOn(desk, "Eli");
    const computer = await turn(bot, "Close the window");
    writeFileSync(app(desk, "locked"), "");
    expect(await call(computer, CLICK)).toEqual(refused("desktop-d is locked, so nothing ran."));
    expect(await troubles(bot)).toEqual([{ kind: "computer", state: "locked", name: "desktop-d" }]);
    expect((await api(home, "GET", `computer-use/${desk.id}`)).body.unavailable).toBe("locked");
    rmSync(app(desk, "locked"));
    await endTurn(bot);
  });

  it.each([["chosen for the chat", (name: string) => botOn(home, name), "Fay"], ["with nothing chosen for the chat", botHere, "Hal"]] as const)("works the same way on the device its own server runs on, %s", async (_, made, name) => {
    const bot = await made(name);
    const click = call(await turn(bot, `Press the button here, ${name}`), CLICK);
    await answerYourComputer(home.url, bot.threadId);
    expect(await click).toEqual(done);
    expect([tools(home), tools(desk)]).toEqual([["desktop_session_start", "desktop_click", "desktop_get"], []]);
    await endTurn(bot);
  });

  it("stops, with every other chat and routine on that device, when the person stops them all there, and no chat elsewhere", async () => {
    const here = await botOn(home, "Zed"), elsewhere = await botOn(desk, "Abe");
    await turn(here, "Tidy the folder on my computer");
    await turn(elsewhere, "Tidy the other folder on my computer");
    const { bot: daily } = (await api(home, "POST", "bots", { name: "Daily", greeting: false })).body;
    const { routine } = (await api(home, "POST", "routines", { name: "Tidy up", prompt: "Tidy up every day.", botId: daily.id, runOn: "here", enabled: false, schedule: { type: "daily", time: "10:00", weekdays: [1] } })).body;
    const { run } = (await api(home, "POST", `routines/${routine.id}/run`)).body;
    expect((await choose(home, await mountedOn("Tidy up every day."), "server-a")).status).toBe(200);

    expect((await api(home, "POST", "local-computer/interrupt", {})).status).toBe(200);
    await soon(() => isBusy(here)).toEqual(false);
    await soon(async () => (await api(home, "GET", "routines")).body.runs.find(({ id }: { id: string }) => id === run.id).status).toEqual("cancelled");
    expect(await isBusy(elsewhere)).toBe(true);
    await endTurn(elsewhere);
  });

  it("is told that a device the person removed can't be used, and so is the chat", async () => {
    const bot = await botOn(desk, "Ned");
    const computer = await turn(bot, "Rename the folder on my computer");
    await desk.unlink();
    expect(await call(computer, CLICK)).toEqual(refused("desktop-d is offline, so nothing ran."));
    expect(await troubles(bot)).toEqual([{ kind: "computer", state: "offline", name: "desktop-d" }]);
    await endTurn(bot);
    desk.relink();
    await soon(async () => (await api(home, "GET", "devices")).body.devices.some(({ id, online }: { id: string; online: boolean }) => id === desk.id && online)).toEqual(true);
  });

  it("keeps a yes the person gave while that device was offline, and does not ask again once it is back", async () => {
    const bot = await scriptedBot("Patient");
    await askToCall(bot, [runOn("desktop-d", "echo reached")]);
    await openYourComputerCard(home.url, bot.threadId);
    await desk.stop();
    await answerYourComputer(home.url, bot.threadId);
    await answered(bot, 1);
    expect(answers()[0]!.failed).toBe(true);
    await soon(() => isBusy(bot)).toEqual(false);

    await desk.start();
    await soon(async () => (await api(home, "GET", `computer-use/${desk.id}`)).body.may).toEqual("ask");
    await askToCall(bot, [runOn("desktop-d", "echo reached")]);
    await answered(bot, 1);
    expect([answers()[0], await computerCards(bot)]).toEqual([{ text: expect.stringContaining("reached"), failed: false }, 1]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("is told when that device goes away during a call and stays offline, and the chat says it once", async () => {
    const bot = await botOn(desk, "Gus");
    const computer = await turn(bot, "Look at the report on my computer");
    const waiting = call(computer, WAIT);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    await desk.stop();
    expect((await waiting).text).toContain("Part of it may have happened: check before you repeat it.");
    const line = { kind: "computer", state: "lost", name: "desktop-d" };
    expect(await troubles(bot)).toEqual([line]);
    expect(await call(computer, CLICK)).toEqual(refused("desktop-d is offline, so nothing ran."));
    expect(await troubles(bot)).toEqual([line]);
    expect((await api(home, "GET", `computer-use/${desk.id}`)).body).toEqual({ unavailable: "offline", may: null });
    await endTurn(bot);
  });
});
