import { existsSync } from "node:fs";
import { expect, it } from "vite-plus/test";
import { hostTimeout } from "./testing/host-timeout.ts";
import { withoutTurnClock } from "./testing/turn-clock-text.ts";
import { count, fixture, sharedFixture, warmUp } from "./testing/delta-context-fixture.ts";

const onSharedServer = sharedFixture();

it("does not hand the model a queued follow-up that a restart recovered with an unknown outcome", () => fixture(async (f) => {
  await f.api("/api/config", { threads: { maxConcurrentPerBot: 1 } }, "PATCH");
  const other = (await f.api(`/api/bots/${f.chief.id}/tasks`, { title: "Second conversation" })).task.threadId;
  await f.api(`/api/bots/${f.chief.id}`, { mainThreadChoice: f.thread }, "PATCH");
  f.plan[f.chief.id] = { turns: [{ reply: "Noted." }, { readyFile: f.gate("hold-ready"), reply: "Held", gateFile: f.gate("hold") }, { reply: "never", gateFile: f.gate("never") }] };
  await f.send("Warm up.", other);
  await f.wait(other);
  await f.send("Hold the only slot.");
  await expect.poll(() => existsSync(f.gate("hold-ready")), { timeout: 15_000 }).toBe(true);
  expect((await f.send("RECOVERED_FOLLOWUP deploy it", other)).queued).toBe(true);
  f.open(f.gate("hold"));
  await expect.poll(() => f.consumed(), { timeout: 15_000 }).toBe(3);
  const interruptedPid = f.launches().at(-1).pid;
  await f.restart(() => {}, "SIGKILL");
  await expect.poll(() => {
    try { process.kill(interruptedPid, 0); return true; } catch { return false; }
  }, { timeout: 5_000 }).toBe(false);
  await expect.poll(async () => (await f.messages(other)).some((m: any) => m.kind === "activity" && m.tool?.name?.includes("Review the result")), { timeout: 20_000 }).toBe(true);
  expect((await f.messages(other)).filter((m: any) => m.role === "user" && m.text?.includes("RECOVERED_FOLLOWUP"))).toHaveLength(1);

  f.plan[f.chief.id] = { reply: "Answered" };
  await f.send("Anything new?", other);
  await f.wait(other);
  const next = f.turns().filter((turn: any) => f.prompt(turn).includes("Anything new?")).at(-1);
  expect(next).toBeDefined();
  expect(f.launches().at(-1).resume).not.toBeNull();
  expect(f.prompt(next)).not.toContain("RECOVERED_FOLLOWUP");
}), hostTimeout(90_000));

it("keeps resuming an ordinary turn after a soul change, as before", () => onSharedServer(async (f) => {
  await warmUp(f);
  await f.api(`/api/bots/${f.chief.id}`, { soul: "NEW_SOUL_MARK Always answer in German." }, "PATCH");
  f.plan[f.chief.id] = { reply: "Noted again." };
  await f.send("Second message.");
  await f.wait();
  expect(f.launches().at(-1).resume).not.toBeNull();
  expect(withoutTurnClock(f.prompt(f.turns().at(-1)))).toBe("Second message.");
}), hostTimeout(60_000));

it("runs a steer written into a resume the provider then rejected as the next turn, once", () => onSharedServer(async (f) => {
  await warmUp(f);
  await f.setMode("resume=dead-session,holdresume=1");
  f.plan[f.chief.id] = { reply: "Four." };
  await f.send("QUESTION_ONE what is 2+2?");
  await expect.poll(() => f.launches().length, { timeout: 15_000 }).toBe(2);
  expect((await f.send("LOST_STEER_MARK and also mention the backups")).steered).toBe(true);
  f.open(f.gate("resume-hold"));
  const asked = (words: string) => f.turns().filter((turn: any) => f.prompt(turn).includes(words)).map((turn: any) => [count(f.prompt(turn), "QUESTION_ONE"), count(f.prompt(turn), "LOST_STEER_MARK")]);
  await expect.poll(() => asked("LOST_STEER_MARK"), { timeout: 20_000 }).toEqual([[0, 1]]);
  await f.wait();
  await f.setMode();
  expect(asked("QUESTION_ONE")).toEqual([[1, 0]]);

  f.plan[f.chief.id] = { reply: "Nothing else." };
  await f.send("NEXT_Q anything else?");
  await f.wait();
  expect(asked("NEXT_Q")).toEqual([[0, 0]]);
  expect(asked("LOST_STEER_MARK")).toHaveLength(1);
}), hostTimeout(90_000));

it("offers a steered message again when only output of the model call already running follows it before the turn fails", () => onSharedServer(async (f) => {
  f.plan[f.chief.id] = { turns: [
    { reply: "Noted." },
    { progress: "Looking into it", gateFile: f.gate("turn"), progressAfterGate: "Still answering the first question", fail: true },
    { reply: "Covered" },
  ] };
  await f.send("Warm up.");
  await f.wait();
  await f.send("Start on the report.");
  await expect.poll(async () => (await f.messages()).some((m: any) => m.role === "bot" && m.text === "Looking into it"), { timeout: 15_000 }).toBe(true);
  expect((await f.send("BUFFERED_STEER also cover costs")).steered).toBe(true);
  f.open(f.gate("turn"));
  await expect.poll(async () => (await f.messages()).some((m: any) => m.role === "bot" && m.text === "Still answering the first question"), { timeout: 15_000 }).toBe(true);
  await f.idle();
  await f.send("Is it done?");
  await f.wait();
  expect(count(f.prompt(f.turns().at(-1)), "BUFFERED_STEER")).toBe(1);
}), hostTimeout(60_000));

it("moves a Codex chat to a new thread with its history when the person clears an effort its thread holds", () => fixture(async (f) => {
  await f.useModel("codex");
  const [model] = await f.codexModels();
  await f.selectModel(model);
  await warmUp(f);
  await f.selectModel(model, { effort: "high" });
  f.plan[f.chief.id] = { reply: "On high effort" };
  await f.send("Think harder about this one.");
  await f.wait();
  expect(f.codexCalls().filter((call: any) => call.method === "thread/resume")).toHaveLength(1);
  expect(f.codexCalls().find((call: any) => call.method === "turn/start")?.params.effort).toBe("high");

  await f.selectModel(model);
  f.plan[f.chief.id] = { reply: "On default effort" };
  await f.send("What is the codename?");
  await f.wait();
  expect(f.codexCalls().filter((call: any) => call.method === "thread/resume")).toHaveLength(0);
  expect(f.codexCalls().filter((call: any) => call.method === "thread/start")).toHaveLength(1);
  expect(f.codexCalls().find((call: any) => call.method === "turn/start")?.params.effort).toBeUndefined();
  expect(count(f.prompt(f.turns().at(-1)), "ORCHID_7Q")).toBe(1);

  f.plan[f.chief.id] = { reply: "Still on default effort" };
  await f.send("And now?");
  await f.wait();
  const next = f.turns().at(-1);
  expect(next.resumedThread).toBeTruthy();
  expect(f.prompt(next)).not.toContain("ORCHID_7Q");
}, { codex: {}, env: { TAKO_CODEX_WARM: "0" } }), hostTimeout(90_000));
