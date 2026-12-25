import { afterEach, describe, expect, it } from "vite-plus/test";

import { ENVELOPE_MARK } from "./envelope.ts";
import { checkInvariants } from "./invariants.ts";
import { Runtime, type BeginRequest } from "./runtime.ts";
import { openRuntimeStore, type RuntimeStore } from "./store.ts";
import { FakeClock } from "./testing/fake-clock.ts";
import { complete, continueTurn, FakeRunner, hang, type ChildSpec } from "./testing/fake-runner.ts";
import { CUT_TWICE, INTERRUPTED_OUTWARD } from "./tree.ts";
import {
  type Assignment,
  type Assignee,
  type EnqueueResult,
  type Origin,
  type Owner,
} from "./types.ts";

const BOTS = {
  chief: { name: "Chief", chief: true },
  dev: { name: "Dev" },
  qa: { name: "QA" },
  ops: { name: "Ops" },
};

const CHIEF_THREAD = "thread-chief";
const PERSON_QUOTE = "Ship the release";
const chiefOwner: Owner = { botId: "chief", threadId: CHIEF_THREAD };

interface World {
  store: RuntimeStore;
  clock: FakeClock;
  runner: FakeRunner;
  rt: Runtime;
  logs: string[];
}

const worlds: World[] = [];

function world(ports: { outward?: boolean } = {}): World {
  const store = openRuntimeStore(":memory:");
  const clock = new FakeClock();
  const runner = new FakeRunner(BOTS, ports);
  const logs: string[] = [];
  const rt = new Runtime(store, runner, { clock, log: (line) => logs.push(line) });
  runner.attach(rt);
  runner.lookup = (id) => store.get(id);
  rt.open();
  const w: World = { store, clock, runner, rt, logs };
  worlds.push(w);
  return w;
}

function reopen(w: World): void {
  w.rt.close();
  w.runner.reboot();
  w.rt = new Runtime(w.store, w.runner, { clock: w.clock, log: (line) => w.logs.push(line) });
  w.runner.attach(w.rt);
  w.rt.open();
}

afterEach(() => {
  for (const w of worlds.splice(0)) {
    w.rt.close();
    w.store.close();
  }
});

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function signature(w: World): string {
  const rows = w.store.all().map((a) => `${a.id}:${a.status}:${a.executions}:${a.restart ?? ""}`).join("|");
  const calls = w.runner.calls.filter((c) => c.method === "run" || c.method === "park" || c.method === "report").length;
  return `${rows}#${calls}#${w.runner.running.size}`;
}

async function drain(w: World, max = 60): Promise<void> {
  let last = "";
  for (let i = 0; i < max; i++) {
    await flush();
    w.rt.tick();
    await flush();
    const now = signature(w);
    if (now === last) return;
    last = now;
  }
  throw new Error(`drain: the runtime did not settle in ${max} rounds`);
}

function get(w: World, id: string): Assignment {
  const a = w.store.get(id);
  if (!a) throw new Error(`no assignment ${id}`);
  return a;
}

function invariants(w: World): void {
  expect(checkInvariants(w.store, w.runner.live())).toEqual([]);
}

function ok(r: EnqueueResult): Assignment {
  if (!r.ok) throw new Error(`enqueue refused: ${r.reason}`);
  return r.assignment;
}

const personOrigin = (): Origin => ({ kind: "person", source: "chat", ref: CHIEF_THREAD, quote: PERSON_QUOTE });
const chiefAssignee = (): Assignee => ({ botId: "chief", destination: { kind: "standing_thread", threadId: CHIEF_THREAD } });

function beginChief(w: World, over: Partial<BeginRequest> = {}): Assignment {
  return w.rt.begin({
    origin: personOrigin(),
    requester: { kind: "person", threadId: CHIEF_THREAD, chief: true },
    assignee: chiefAssignee(),
    brief: PERSON_QUOTE,
    level: "auto",
    ...over,
  });
}

let seq = 0;
function workFor(bot: string, brief: string, over: Partial<ChildSpec> = {}): ChildSpec {
  seq += 1;
  return { assignee: { botId: bot, destination: { kind: "work_thread", threadId: `work-${bot}-${seq}` } }, brief, ...over };
}

function enqueueFrom(w: World, parent: Assignment, spec: ChildSpec): EnqueueResult {
  return w.rt.enqueue(w.runner.childRequest(parent, spec));
}

const kinds = (w: World, id: string): string[] => w.store.events(id).map((e) => e.kind);

describe("§6 no runtime limits or clocks", () => {
  it("S12 a cancelled child still owes its requester the resume turn", async () => {
    const w = world();
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "Build")));
    w.rt.end(root.id, { ok: true, text: "" });
    expect(get(w, root.id).status).toBe("waiting");
    w.rt.cancel(child.id, "not needed");
    await drain(w);

    expect(get(w, child.id)).toMatchObject({ status: "cancelled", outcome: "stopped" });
    expect(w.runner.runs(child.id)).toHaveLength(0);
    expect(w.runner.reports(child.id)).toHaveLength(1);
    const rootRuns = w.runner.runs(root.id);
    expect(rootRuns).toHaveLength(1);
    expect(rootRuns[0].input!.settled?.map((a) => a.id)).toEqual([child.id]);
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });
});

describe("§2 admission", () => {
  it("S21 a child addressed to the parent's own thread waits until the parent's turn ends", async () => {
    const w = world();
    const root = w.rt.begin({
      origin: { kind: "person", source: "chat", ref: "chief-chat", quote: "Team, ship it" },
      requester: { kind: "person", threadId: "chief-chat", chief: true },
      assignee: { botId: "chief", destination: { kind: "standing_thread", threadId: "chief-chat" } },
      brief: "Team, ship it",
      level: "auto",
    });
    const child = ok(
      enqueueFrom(w, root, { assignee: { botId: "dev", destination: { kind: "standing_thread", threadId: "chief-chat" } }, brief: "Dev, build it" }),
    );
    for (let i = 0; i < 3; i++) {
      w.rt.tick();
      await flush();
    }
    expect(get(w, child.id).status).toBe("queued");
    expect(w.runner.runs(child.id)).toHaveLength(0);
    invariants(w);

    w.runner.script("dev", complete("built"));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);
    expect(w.runner.runs(child.id)).toHaveLength(1);
    expect(get(w, child.id)).toMatchObject({ status: "completed", result: "built" });
    expect(w.runner.runs(root.id)).toHaveLength(1);
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });
});

describe("§8 ports", () => {
  it("S23d a validate refusal at dispatch ends the row failed(refused), reported, never run", async () => {
    const w = world();
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "Build")));
    w.runner.validateReasons.set("dev", "dev was deleted");
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);
    expect(get(w, child.id)).toMatchObject({ status: "failed", outcome: "refused" });
    expect(kinds(w, child.id)).toContain("refused");
    expect(w.runner.runs(child.id)).toHaveLength(0);
    expect(w.runner.reports(child.id)).toHaveLength(1);
    expect(w.runner.runs(root.id)).toHaveLength(1);
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });
});

describe("§3 one level rule", () => {
  it("S25 outside work a Chief requests gets no raised level", async () => {
    const w = world();
    const outsideRoot = w.rt.begin({
      origin: { kind: "outside", source: "webhook", ref: "hook-1" },
      requester: { kind: "person", threadId: "thread-hook", chief: true },
      assignee: { botId: "chief", destination: { kind: "standing_thread", threadId: "thread-hook" } },
      brief: "Webhook: deploy",
      level: "full",
    });
    const outside = ok(enqueueFrom(w, outsideRoot, workFor("dev", "Deploy", { levels: { own: "ask", chief: "full" }, driverKind: "claudeAgent" })));
    expect(outside.level).toBe("ask");
    expect(outside.levelSource).toBe("own");

    w.rt.end(outsideRoot.id, { ok: true, text: "" });
    await drain(w);
    expect(w.runner.runs(outside.id)[0].input!.level).toBe("ask");
    invariants(w);
  });
});

describe("§5/§2 ported from the delegation ledger", () => {
  it("S26 a queued row waits across a restart and runs once it can start", async () => {
    const w = world();
    const root = beginChief(w);
    w.runner.setCanStart("dev", false);
    const child = ok(enqueueFrom(w, root, workFor("dev", "Leftover")));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);
    expect(get(w, child.id).status).toBe("queued");

    w.clock.advance(5_000);
    reopen(w);
    await drain(w);
    expect(get(w, child.id).status).toBe("queued");
    expect(get(w, child.id).outcome).toBeUndefined();
    invariants(w);

    w.clock.advance(999);
    await drain(w);
    expect(get(w, child.id).status).toBe("queued");
    w.runner.setCanStart("dev", true);
    w.runner.script("dev", complete("done on Monday"));
    await drain(w);
    expect(get(w, child.id)).toMatchObject({ status: "completed", outcome: "done", result: "done on Monday" });
    expect(w.runner.runs(child.id)).toHaveLength(1);
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });

  it("S28 a one-way notice outlives its sender's turn that ended failed: the sender settles, the notice still runs and reports", async () => {
    const w = world();
    const root = beginChief(w);
    const notice = ok(enqueueFrom(w, root, workFor("dev", "FYI: the build is red", { mode: "notify", reply: "none" })));
    w.runner.script("dev", hang());
    w.rt.end(root.id, { ok: false, text: "the chief's turn crashed" });
    await drain(w);
    expect(get(w, root.id)).toMatchObject({ status: "failed", outcome: "provider_error" });
    expect(get(w, notice.id).status).toBe("running");
    expect(w.runner.running.has(notice.id)).toBe(true);
    expect(w.runner.runs(notice.id)[0].signal!.aborted).toBe(false);
    invariants(w);

    w.runner.release(notice.id, complete("noted"));
    await drain(w);
    expect(get(w, notice.id)).toMatchObject({ status: "completed", outcome: "done", result: "noted" });
    expect(w.runner.reports(notice.id)).toHaveLength(1);
    expect(w.store.inbox(chiefOwner, false)).toEqual([]);
    expect(w.runner.runs(root.id)).toHaveLength(0);
    expect(get(w, root.id).status).toBe("failed");
    expect(w.store.all({ nonTerminal: true })).toEqual([]);
    invariants(w);
  });

  it("S29 two hand-offs addressed to one thread run one after the other, and each one's end wakes the requester", async () => {
    const w = world();
    const root = beginChief(w);
    const devThread: Assignee = { botId: "dev", destination: { kind: "work_thread", threadId: "work-dev-shared" } };
    const first = ok(enqueueFrom(w, root, { assignee: devThread, brief: "First" }));
    const second = ok(enqueueFrom(w, root, { assignee: devThread, brief: "Second" }));
    w.runner.script("dev", hang(), complete("second done"));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);
    expect(get(w, first.id).status).toBe("running");
    expect(get(w, second.id).status).toBe("queued");
    expect(w.runner.runs(second.id)).toHaveLength(0);
    for (let i = 0; i < 3; i++) {
      w.rt.tick();
      await flush();
    }
    expect(w.runner.runs(second.id)).toHaveLength(0);
    expect(get(w, root.id).status).toBe("waiting");
    invariants(w);

    w.runner.release(first.id, complete("first done"));
    await drain(w);
    expect(get(w, first.id)).toMatchObject({ status: "completed", result: "first done" });
    expect(get(w, second.id)).toMatchObject({ status: "completed", result: "second done" });
    expect(w.runner.runs(second.id)).toHaveLength(1);
    expect(w.runner.runs(root.id).map((r) => r.input!.settled?.map((a) => a.id))).toEqual([[first.id], [second.id]]);
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });
});

describe("§2/§5 every turn a root", () => {
  const CARDS = ["msg-connector-1", "msg-secret-2"];
  const CONNECTED = "Tako app connection update: the user securely connected GitHub. Continue the task.";

  it("R-S2b a root continues in place after its child settled, then resumes with the result", async () => {
    const w2 = world();
    const root2 = beginChief(w2);
    const child = ok(enqueueFrom(w2, root2, workFor("dev", "Build")));
    w2.runner.script("dev", complete("built"));
    w2.runner.script(root2.id, continueTurn("reviewing", "Cap."), complete("reviewed"));
    w2.rt.end(root2.id, { ok: true, text: "" });
    await drain(w2);
    expect(get(w2, child.id).status).toBe("completed");
    expect(get(w2, root2.id)).toMatchObject({ status: "completed", result: "reviewed", executions: 3 });
    invariants(w2);
  });

  it("R-S2c a child's cap continues in place: no report, no wake, the requester resumes once with the final result", async () => {
    const w = world();
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "Build the thing")));
    w.runner.script("dev", continueTurn("half built", "Step cap: 64 rounds.", "/handoffs/dev-1.md"), complete("built"));
    w.runner.script("chief", complete("reviewed"));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);

    const runs = w.runner.runs(child.id);
    expect(runs).toHaveLength(2);
    expect(runs[0].input!.turn).toBe("first");
    expect(runs[1].input!.turn).toBe("continued");
    expect(runs[1].input!.continuation).toEqual({ note: "Step cap: 64 rounds.", handoffPath: "/handoffs/dev-1.md" });
    expect(runs[1].input!.envelope.startsWith(ENVELOPE_MARK)).toBe(true);
    expect(get(w, child.id)).toMatchObject({ status: "completed", result: "built", executions: 2 });
    expect(w.runner.reports(child.id)).toHaveLength(1);
    expect(w.store.inbox(chiefOwner, false).map((i) => i.kind)).toEqual(["settled"]);
    expect(kinds(w, child.id)).toEqual(["enqueued", "admitted", "started", "continued", "admitted", "started", "settled", "reported", "woken"]);
    const rootRuns = w.runner.runs(root.id);
    expect(rootRuns).toHaveLength(1);
    expect(rootRuns[0].input!.settled?.map((a) => [a.id, a.result])).toEqual([[child.id, "built"]]);
    expect(get(w, root.id)).toMatchObject({ status: "completed", result: "reviewed" });
    invariants(w);
  });

  it("R-S3b a root continued in place and then cut is dispatched normally after the restart, still as the continued turn", async () => {
    const w = world();
    const root = beginChief(w);
    w.rt.end(root.id, { ok: true, text: "half", continue: { note: "Cap.", handoffPath: "/h/1.md" } });
    expect(get(w, root.id).status).toBe("queued");
    reopen(w);
    expect(get(w, root.id)).toMatchObject({ status: "queued", restarts: 0, continuation: { note: "Cap.", handoffPath: "/h/1.md", count: 1 } });
    expect(get(w, root.id).restart).toBeUndefined();
    await drain(w);
    expect(w.runner.runs(root.id)).toHaveLength(1);
    expect(w.runner.runs(root.id)[0].input).toMatchObject({ turn: "continued", restartNote: "", continuation: { note: "Cap.", handoffPath: "/h/1.md" } });
    expect(get(w, root.id)).toMatchObject({ status: "completed", executions: 2 });
    invariants(w);
  });

  it("R-S4c a root's cards stay on the row at close and open, and a stop while parked ends it stopped with the cards gone", async () => {
    const w = world();
    const root = beginChief(w);
    w.rt.end(root.id, { ok: true, text: "", needsInput: { question: "Connect GitHub", cards: CARDS } });
    reopen(w);
    expect(get(w, root.id).cards).toEqual(CARDS);
    w.rt.cancel(root.id, "Stopped by user");
    const stopped = get(w, root.id);
    expect(stopped).toMatchObject({ status: "cancelled", outcome: "stopped" });
    expect(stopped.question).toBeUndefined();
    expect(w.rt.answer(root.id, CONNECTED)).toBe(false);
    await drain(w);
    expect(w.runner.runs(root.id)).toHaveLength(0);
    expect(w.runner.reports(root.id)).toHaveLength(1);
    invariants(w);
  });
});

describe("§5 outward / §2 continuing in place", () => {
  it("R-S9 a rerun turn that then acted outward ends failed(interrupted) with what it did, not cut twice", async () => {
    const u = world();
    const uroot = beginChief(u);
    const twice = ok(enqueueFrom(u, uroot, workFor("dev", "Deploy")));
    u.runner.script("dev", hang(), hang());
    u.rt.end(uroot.id, { ok: true, text: "" });
    await drain(u);
    reopen(u);
    await drain(u);
    expect(get(u, twice.id)).toMatchObject({ status: "running", restarts: 1, executions: 2 });
    u.runner.setOutward(twice.id, ["git commit", "git push"]);
    reopen(u);
    expect(get(u, twice.id)).toMatchObject({ status: "failed", outcome: "interrupted", restarts: 1, executions: 2,
      outcomeDetail: `${INTERRUPTED_OUTWARD} committed (git commit), pushed (git push); not resumed, so nothing is done twice.` });
    expect(get(u, twice.id).result).not.toBe(CUT_TWICE);
    await drain(u);
    expect(u.runner.runs(uroot.id)[0].input!.restartNote).toContain("Dev (cut after an outward action, not resumed: see its result)");
    expect(get(u, uroot.id).status).toBe("completed");
    invariants(u);
  });

  it("R-S10 a host without the port, or one that throws, reruns the cut turn as before; a turn that handed out work is never asked", async () => {
    const w = world({ outward: false });
    expect(w.runner.outward).toBeUndefined();
    const root = beginChief(w);
    reopen(w);
    expect(get(w, root.id)).toMatchObject({ status: "queued", restart: "rerun", restarts: 1 });
    expect(w.runner.callsOf("outward")).toEqual([]);
    await drain(w);
    expect(w.runner.runs(root.id)[0].input!.turn).toBe("rerun");
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);

    const v = world();
    const vroot = beginChief(v);
    v.runner.outward = () => { throw new Error("activity rows locked"); };
    reopen(v);
    expect(get(v, vroot.id)).toMatchObject({ status: "queued", restart: "rerun", restarts: 1 });
    expect(v.logs.some((line) => /outward threw/.test(line))).toBe(true);
    await drain(v);
    expect(get(v, vroot.id).status).toBe("completed");
    invariants(v);

    const u = world();
    const uroot = beginChief(u);
    const child = ok(enqueueFrom(u, uroot, workFor("dev", "Build")));
    u.runner.script("dev", hang(), complete("built"));
    u.runner.script("chief", complete("reviewed"));
    u.runner.setOutward(uroot.id, ["git push"]);
    u.rt.tick();
    await flush();
    expect(get(u, child.id).status).toBe("running");
    reopen(u);
    expect(get(u, uroot.id)).toMatchObject({ status: "waiting", restart: "cut" });
    expect(u.runner.callsOf("outward").map((c) => c.id)).toEqual([child.id]);
    await drain(u);
    expect(get(u, uroot.id).status).toBe("completed");
    invariants(u);
  });
});
