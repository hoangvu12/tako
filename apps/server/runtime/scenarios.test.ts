import { afterEach, describe, expect, it } from "vite-plus/test";

import { ENVELOPE_MARK } from "./envelope.ts";
import { checkInvariants, replayStatus } from "./invariants.ts";
import { Runtime, type BeginRequest } from "./runtime.ts";
import { openRuntimeStore, type RuntimeStore } from "./store.ts";
import { FakeClock } from "./testing/fake-clock.ts";
import { complete, continueTurn, custom, fail, FakeRunner, handOut, hang, needsInput, type ChildSpec } from "./testing/fake-runner.ts";
import { CUT_TWICE, INTERRUPTED_OUTWARD } from "./tree.ts";
import {
  terminal,
  type Assignment,
  type Assignee,
  type EnqueueResult,
  type Limits,
  type Origin,
  type Owner,
  type Requester,
  type Status,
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
  limits: Partial<Limits>;
  logs: string[];
}

const worlds: World[] = [];

function world(limits: Partial<Limits> = {}, ports: { outward?: boolean } = {}): World {
  const store = openRuntimeStore(":memory:");
  const clock = new FakeClock();
  const runner = new FakeRunner(BOTS, ports);
  const logs: string[] = [];
  const rt = new Runtime(store, runner, { clock, limits, log: (line) => logs.push(line) });
  runner.attach(rt);
  runner.lookup = (id) => store.get(id);
  rt.open();
  const w: World = { store, clock, runner, rt, limits, logs };
  worlds.push(w);
  return w;
}

function reopen(w: World): void {
  w.rt.close();
  w.runner.reboot();
  w.rt = new Runtime(w.store, w.runner, { clock: w.clock, limits: w.limits, log: (line) => w.logs.push(line) });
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

describe("§2 lifecycle", () => {
  it("S03 a chain of any depth is accepted", async () => {
    const w = world();
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "Build")));
    let grand: EnqueueResult | undefined;
    let great: EnqueueResult | undefined;
    w.runner.script("dev", custom(({ handOut: give }) => { grand = give(workFor("qa", "Test")); return { kind: "completed", text: "built" }; }), complete("dev final"));
    w.runner.script("qa", custom(({ handOut: give }) => { great = give(workFor("ops", "Deploy")); return { kind: "completed", text: "tested" }; }), complete("qa final"));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);
    expect(ok(grand!).depth).toBe(2);
    expect(ok(great!).depth).toBe(3);
    expect(get(w, ok(great!).id).status).toBe("completed");
    expect(get(w, child.id).status).toBe("completed");
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });

  it("S04 work back to an ancestor is accepted and runs", async () => {
    const w = world();
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "Build")));
    let back: EnqueueResult | undefined;
    w.runner.script("dev", custom(({ handOut: give }) => {
      back = give({ assignee: { botId: "chief", destination: { kind: "work_thread", threadId: "chief-review" } }, brief: "Please review" });
      return { kind: "completed", text: "built" };
    }), complete("dev final"));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);
    const review = ok(back!);
    expect(review.parentId).toBe(child.id);
    expect(get(w, review.id).status).toBe("completed");
    expect(get(w, child.id).status).toBe("completed");
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });

  it("S05 consult mode runs with RunInput.mode consult", async () => {
    const w = world();
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "What does the build do?", { mode: "consult" })));
    expect(child.mode).toBe("consult");
    expect(child.reply).toBe("resume");
    w.runner.script("dev", complete("it builds"));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);

    const runs = w.runner.runs(child.id);
    expect(runs).toHaveLength(1);
    expect(runs[0].input!.mode).toBe("consult");
    expect(runs[0].input!.envelope.startsWith(ENVELOPE_MARK)).toBe(true);
    expect(get(w, child.id)).toMatchObject({ status: "completed", outcome: "done", result: "it builds" });
    expect(w.runner.reports(child.id)).toHaveLength(1);
    expect(w.runner.runs(root.id)).toHaveLength(1);
    expect(w.runner.runs(root.id)[0].input!.settled?.map((a) => a.id)).toEqual([child.id]);
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });

  it("S06 notify mode: no inbox, no resume, terminal recorded", async () => {
    const w = world();
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "FYI: release at 5", { mode: "notify", reply: "none" })));
    expect(child.mode).toBe("notify");
    expect(child.reply).toBe("none");
    w.runner.script("dev", complete("noted"));
    w.rt.end(root.id, { ok: true, text: "told dev" });
    await drain(w);

    const c = get(w, child.id);
    expect(c.status).toBe("completed");
    expect(c.outcome).toBe("done");
    expect(kinds(w, child.id)).toContain("settled");
    expect(w.runner.runs(child.id)).toHaveLength(1);
    expect(w.runner.runs(child.id)[0].input!.mode).toBe("notify");
    expect(w.store.inbox(chiefOwner, false)).toEqual([]);
    expect(w.runner.runs(root.id)).toHaveLength(0);
    expect(w.runner.reports(child.id).length).toBeLessThanOrEqual(1);
    const r = get(w, root.id);
    expect(terminal(r.status)).toBe(true);
    expect(r.status).toBe("completed");
    invariants(w);
  });

  it("S07 needs_input: park, answer(), the next run carries the answer", async () => {
    const w = world({ inputWaitMs: 600_000 });
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "Pick a colour")));
    w.runner.script("dev", needsInput("Which colour?"), complete("blue it is"));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);

    const parked = get(w, child.id);
    expect(parked.status).toBe("needs_input");
    expect(parked.question).toBe("Which colour?");
    expect(parked.answer).toBeUndefined();
    expect(w.runner.parks(child.id)).toHaveLength(1);
    expect(w.runner.parks(child.id)[0].question).toBe("Which colour?");
    expect(w.runner.parked.has(child.id)).toBe(true);
    expect(w.runner.running.size).toBe(0);
    expect(kinds(w, child.id)).toContain("parked");
    expect(get(w, root.id).status).toBe("waiting");
    expect(w.rt.liveEdges()).toEqual([expect.objectContaining({ targetBotId: "dev", state: "needs_input" })]);
    invariants(w);

    w.clock.advance(120_000);
    await drain(w);
    expect(get(w, child.id).status).toBe("needs_input");
    expect(get(w, root.id).status).toBe("waiting");

    expect(w.rt.answer("no-such-id", "x")).toBe(false);
    expect(w.rt.answer(root.id, "x")).toBe(false);
    expect(w.rt.answer(child.id, "blue")).toBe(true);
    expect(kinds(w, child.id)).toContain("answered");
    await drain(w);

    const runs = w.runner.runs(child.id);
    expect(runs).toHaveLength(2);
    expect(runs[0].input!.answer).toBeUndefined();
    expect(runs[1].input!.answer).toBe("blue");
    expect(runs[1].input!.envelope.startsWith(ENVELOPE_MARK)).toBe(true);
    const done = get(w, child.id);
    expect(done).toMatchObject({ status: "completed", outcome: "done", result: "blue it is" });
    expect(done.executions).toBe(2);
    expect(w.runner.parked.size).toBe(0);
    expect(w.runner.reports(child.id)).toHaveLength(1);
    expect(w.store.inbox(chiefOwner, false).filter((i) => i.kind === "settled")).toHaveLength(1);
    expect(w.runner.runs(root.id).map((run) => [run.input!.asked?.map((a) => a.id), run.input!.settled?.map((a) => a.id)]))
      .toEqual([[[child.id], undefined], [undefined, [child.id]]]);
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });

  it("S07b needs_input expiry → failed(expired), never completed, parent woken once (I5)", async () => {
    const w = world({ inputWaitMs: 1_000 });
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "Pick a colour")));
    w.runner.script("dev", needsInput("Which colour?"), complete("never"));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);
    expect(get(w, child.id).status).toBe("needs_input");

    w.clock.advance(999);
    await drain(w);
    expect(get(w, child.id).status).toBe("needs_input");

    w.clock.advance(2);
    await drain(w);
    const c = get(w, child.id);
    expect(c.status).toBe("failed");
    expect(c.outcome).toBe("expired");
    expect(kinds(w, child.id)).not.toContain("answered");
    expect(w.runner.runs(child.id)).toHaveLength(1);
    expect(w.runner.reports(child.id)).toHaveLength(1);
    expect(w.runner.parked.size).toBe(0);
    expect(w.rt.answer(child.id, "too late")).toBe(false);

    const rootRuns = w.runner.runs(root.id);
    expect(rootRuns).toHaveLength(2);
    expect(rootRuns[0].input!.asked?.map((a) => a.id)).toEqual([child.id]);
    expect(rootRuns[1].input!.settled?.map((a) => [a.id, a.status, a.outcome])).toEqual([[child.id, "failed", "expired"]]);
    expect(w.store.inbox(chiefOwner, false).filter((i) => i.kind === "settled")).toHaveLength(1);
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });
});

describe("§6 no runtime limits or clocks", () => {
  it("S11 any number of requests is accepted, and the requester is woken with every result", async () => {
    const w = world();
    const root = beginChief(w);
    const children: Assignment[] = [];
    for (let i = 0; i < 30; i++) children.push(ok(enqueueFrom(w, root, workFor("dev", `Task ${i}`))));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w, 200);
    expect(children.every((c) => get(w, c.id).status === "completed")).toBe(true);
    const pointed = w.runner.runs(root.id).flatMap((r) => r.input!.settled?.map((a) => a.id) ?? []);
    expect(pointed.sort()).toEqual(children.map((c) => c.id).sort());
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });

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

describe("§1 roots of every kind", () => {
  it("S19 routine_run root: the same flow with origin routine", async () => {
    const w = world();
    const thread = "thread-routine";
    const owner: Owner = { botId: "chief", threadId: thread };
    const root = w.rt.begin({
      origin: { kind: "routine", source: "routine", ref: "routine-9" },
      requester: { kind: "routine_run", botId: "chief", threadId: thread, runId: "rr-1" },
      assignee: { botId: "chief", destination: { kind: "standing_thread", threadId: thread } },
      brief: "Nightly: check the build",
      level: "auto",
    });
    expect(root.origin.kind).toBe("routine");
    const child = ok(enqueueFrom(w, root, workFor("dev", "Check the build")));
    expect(child.origin).toEqual(root.origin);
    expect(child.requester).toMatchObject({ kind: "bot_turn", botId: "chief", threadId: thread });
    w.runner.script("dev", complete("green"));
    w.runner.script("chief", complete("logged"));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);

    expect(get(w, child.id)).toMatchObject({ status: "completed", result: "green" });
    expect(w.runner.runs(child.id)[0].input!.envelope.startsWith(ENVELOPE_MARK)).toBe(true);
    expect(w.runner.reports(child.id)).toHaveLength(1);
    const rootRuns = w.runner.runs(root.id);
    expect(rootRuns).toHaveLength(1);
    expect(rootRuns[0].input!.settled?.map((x) => x.id)).toEqual([child.id]);
    const inbox = w.store.inbox(owner, false).filter((i) => i.assignmentId === child.id);
    expect(inbox).toHaveLength(1);
    expect(inbox[0].kind).toBe("settled");
    expect(inbox[0].deliveredAt).toBeDefined();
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

describe("§7 invariants", () => {
  it("S22 I7: replaying a row's events yields its status", async () => {
    const w = world();
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "Build")));
    const refusedAtDispatch = ok(enqueueFrom(w, root, workFor("ops", "Deploy")));
    w.runner.validateReasons.set(refusedAtDispatch.id, "ops has no computer");
    const failing = ok(enqueueFrom(w, root, workFor("ops", "Flaky deploy")));
    w.runner.script(failing.id, fail("provider_error", "boom"));
    w.runner.script("dev", handOut([workFor("qa", "Test")], complete("built")), complete("verified"));
    w.runner.script("qa", needsInput("Which browser?"), complete("tested"));
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);
    const grand = w.store.children(child.id)[0];
    expect(get(w, grand.id).status).toBe("needs_input");

    const snapshotStatuses = () => {
      const seen = new Map<string, Status[]>();
      for (const call of w.runner.callsOf("changed")) {
        for (const row of call.rows ?? []) {
          const list = seen.get(row.id) ?? [];
          if (list[list.length - 1] !== row.status) list.push(row.status);
          seen.set(row.id, list);
        }
      }
      return seen;
    };

    for (const row of w.store.all()) {
      const events = w.store.events(row.id);
      expect(events.length).toBeGreaterThan(0);
      expect(events[0].kind).toBe("enqueued");
      expect(replayStatus(events)).toBe(row.status);
    }

    expect(w.rt.answer(grand.id, "firefox")).toBe(true);
    await drain(w);
    expect(get(w, root.id).status).toBe("completed");
    expect(get(w, refusedAtDispatch.id)).toMatchObject({ status: "failed", outcome: "refused" });
    expect(get(w, failing.id)).toMatchObject({ status: "failed", outcome: "provider_error" });

    const seen = snapshotStatuses();
    for (const row of w.store.all()) {
      const events = w.store.events(row.id);
      expect(replayStatus(events)).toBe(row.status);
      const ats = events.map((e) => e.at);
      expect(ats).toEqual(ats.toSorted((x, y) => x - y));
      const transitions = seen.get(row.id) ?? [];
      expect(events.length).toBeGreaterThanOrEqual(transitions.length);
    }
    invariants(w);
  });
});

describe("§8 ports", () => {
  it("S23 write-before-act: the row reads running before run(); a throwing run leaves a failed row, never a throw out of tick()", async () => {
    const w = world();
    const root = beginChief(w);
    const broken = ok(enqueueFrom(w, root, workFor("dev", "Build")));
    const fine = ok(enqueueFrom(w, root, workFor("qa", "Test")));
    w.runner.throwOnce("run");
    w.runner.script("qa", complete("tested"));
    w.rt.end(root.id, { ok: true, text: "" });
    expect(() => w.rt.tick()).not.toThrow();
    await drain(w);

    const runs = w.runner.runs();
    expect(runs.length).toBeGreaterThanOrEqual(2);
    for (const call of runs) expect(call.storedStatus).toBe("running");
    const b = get(w, broken.id);
    expect(b.status).toBe("failed");
    expect(b.outcome).toBeDefined();
    expect(kinds(w, broken.id)).toContain("settled");
    expect(w.runner.reports(broken.id)).toHaveLength(1);
    expect(get(w, fine.id)).toMatchObject({ status: "completed", result: "tested" });
    expect(w.runner.runs(root.id)).toHaveLength(1);
    expect(w.runner.runs(root.id)[0].input!.settled?.map((x) => x.id).sort()).toEqual([broken.id, fine.id].sort());
    expect(get(w, root.id).status).toBe("completed");
    expect(w.logs.length).toBeGreaterThan(0);
    invariants(w);
  });

  it("S23b a run() that rejects leaves a failed row with an event", async () => {
    const w = world();
    const root = beginChief(w);
    const child = ok(enqueueFrom(w, root, workFor("dev", "Build")));
    w.runner.rejectRunOnce();
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);
    const c = get(w, child.id);
    expect(c.status).toBe("failed");
    expect(kinds(w, child.id)).toContain("settled");
    expect(w.runner.runs(child.id)).toHaveLength(1);
    expect(w.runner.reports(child.id)).toHaveLength(1);
    expect(w.runner.runs(root.id)).toHaveLength(1);
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);
  });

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
  it("S25 a Chief at full with a person origin lifts the child to full on every engine; outside lineage inherits nothing", async () => {
    const w = world();
    const root = beginChief(w, { level: "full" });
    const lifted = ok(enqueueFrom(w, root, workFor("dev", "Build", { levels: { own: "ask", chief: "full" }, driverKind: "claudeAgent" })));
    expect(lifted.level).toBe("full");
    expect(lifted.levelSource).toBe("chief");
    const anyEngine = ok(enqueueFrom(w, root, workFor("qa", "Test", { levels: { own: "ask", chief: "full" }, driverKind: "unknownAgent" })));
    expect(anyEngine.level).toBe("full");
    expect(anyEngine.levelSource).toBe("chief");
    const edits = ok(enqueueFrom(w, root, workFor("ops", "Deploy", { levels: { own: "ask", chief: "auto" }, driverKind: "geminiAgent" })));
    expect(edits.level).toBe("edits");
    expect(edits.levelSource).toBe("engine_cap");
    const ownWins = ok(enqueueFrom(w, root, workFor("dev", "Lint", { levels: { own: "full", chief: "edits" }, driverKind: "claudeAgent" })));
    expect(ownWins.level).toBe("full");
    expect(ownWins.levelSource).toBe("own");
    const customNeverTravels = ok(enqueueFrom(w, root, workFor("dev", "Shell", { levels: { own: "ask", chief: "custom" }, driverKind: "codex" })));
    expect(customNeverTravels.level).toBe("ask");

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

    w.rt.end(root.id, { ok: true, text: "" });
    w.rt.end(outsideRoot.id, { ok: true, text: "" });
    await drain(w);

    for (const call of w.runner.runs()) expect(call.input!.level).toBe(get(w, call.id!).level);
    expect(w.runner.runs(lifted.id)[0].input!.level).toBe("full");
    expect(w.runner.runs(outside.id)[0].input!.level).toBe("ask");
    expect(get(w, root.id).status).toBe("completed");
    expect(get(w, outsideRoot.id).status).toBe("completed");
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

  it("S27 an external runtime's failed and cancelled children land in its inbox and never run the requester", async () => {
    const w = world();
    const ext: Requester = { kind: "external_runtime", runId: "run-ext" };
    const root = w.rt.begin({
      origin: { kind: "outside", source: "external_runtime", ref: "run-ext" },
      requester: ext,
      assignee: { botId: "chief", destination: { kind: "standing_thread", threadId: "ext-thread" } },
      brief: "Two hand-offs",
      level: "ask",
      reply: "poll",
    });
    const broken = ok(enqueueFrom(w, root, workFor("dev", "Never works", { requester: ext, reply: "poll" })));
    const stuck = ok(enqueueFrom(w, root, workFor("qa", "Never starts", { requester: ext, reply: "poll" })));
    w.runner.script("dev", fail("provider_error", "no such engine"));
    w.runner.setCanStart("qa", false);
    w.rt.end(root.id, { ok: true, text: "" });
    await drain(w);
    expect(get(w, broken.id)).toMatchObject({ status: "failed", outcome: "provider_error", result: "no such engine" });
    expect(get(w, stuck.id).status).toBe("queued");
    expect(get(w, root.id).status).toBe("waiting");

    w.clock.advance(7 * 24 * 60 * 60_000);
    await drain(w);
    expect(get(w, stuck.id).status).toBe("queued");
    w.rt.cancel(stuck.id, "not needed");
    await drain(w);
    expect(get(w, stuck.id)).toMatchObject({ status: "cancelled", outcome: "stopped" });
    expect(w.runner.runs(stuck.id)).toHaveLength(0);
    expect(w.runner.reports(broken.id)).toHaveLength(1);
    expect(w.runner.reports(stuck.id)).toHaveLength(1);
    expect(w.runner.runs(root.id)).toHaveLength(0);
    expect(get(w, root.id).status).toBe("completed");
    invariants(w);

    const polled = w.rt.poll({ runId: "run-ext" });
    expect(polled.items.map((i) => [i.assignmentId, i.kind]).sort()).toEqual([[broken.id, "settled"], [stuck.id, "settled"]].sort());
    expect(polled.assignments.map((a) => [a.id, a.outcome]).sort()).toEqual([[broken.id, "provider_error"], [stuck.id, "stopped"]].sort());
    expect(w.rt.poll({ runId: "run-ext" }).items).toEqual([]);
    expect(w.rt.status(root.id)?.children.map((c) => c.status)).toEqual(["failed", "cancelled"]);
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

  it("R-S4 answer() on a root that is not parked is false; a root parked on cards never expires; a child's NEEDS INPUT park still does", async () => {
    const w = world({ inputWaitMs: 1_000 });
    const running = beginChief(w);
    expect(w.rt.answer(running.id, "typed while running")).toBe(false);
    expect(get(w, running.id).status).toBe("running");
    expect(kinds(w, running.id)).not.toContain("answered");

    const child = ok(enqueueFrom(w, running, workFor("dev", "Pick a colour")));
    w.runner.script("dev", needsInput("Which colour?"), complete("never"));
    w.rt.end(running.id, { ok: true, text: "", needsInput: { question: "Connect GitHub", cards: ["msg-1"] } });
    await drain(w);
    expect(get(w, running.id).status).toBe("needs_input");
    expect(get(w, child.id).status).toBe("needs_input");
    invariants(w);

    w.clock.advance(10 * 24 * 60 * 60_000);
    await drain(w);
    expect(get(w, child.id)).toMatchObject({ status: "failed", outcome: "expired" });
    expect(get(w, running.id).status).toBe("needs_input");
    expect(get(w, running.id).cards).toEqual(["msg-1"]);
    expect(w.rt.answer(child.id, "too late")).toBe(false);
    expect(w.runner.runs(running.id)).toHaveLength(0);
    invariants(w);

    w.runner.script(running.id, complete("late but done"));
    expect(w.rt.answer(running.id, CONNECTED)).toBe(true);
    await drain(w);
    const run = w.runner.runs(running.id);
    expect(run).toHaveLength(1);
    expect(run[0].input!.turn).toBe("answered");
    expect(run[0].input!.settled?.map((a) => [a.id, a.outcome])).toEqual([[child.id, "expired"]]);
    expect(get(w, running.id)).toMatchObject({ status: "completed", result: "late but done" });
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
    expect(stopped.cards).toBeUndefined();
    expect(w.rt.answer(root.id, CONNECTED)).toBe(false);
    await drain(w);
    expect(w.runner.runs(root.id)).toHaveLength(0);
    expect(w.runner.reports(root.id)).toHaveLength(1);
    invariants(w);
  });

  it("R-S5 prune(before) removes only terminal trees older than before, never a tree with a non-terminal node", async () => {
    const w = world();
    const t0 = w.clock.now();
    const done = beginChief(w);
    const doneChild = ok(enqueueFrom(w, done, workFor("dev", "Old work")));
    w.rt.end(done.id, { ok: true, text: "" });
    await drain(w);
    expect(get(w, done.id).status).toBe("completed");
    const parked = w.rt.begin({ origin: { kind: "person", source: "chat", ref: "thread-parked", quote: "Connect" },
      requester: { kind: "person", threadId: "thread-parked" }, assignee: { botId: "qa", destination: { kind: "standing_thread", threadId: "thread-parked" } },
      brief: "Connect", level: "ask" });
    w.rt.end(parked.id, { ok: true, text: "", needsInput: { question: "Connect GitHub", cards: ["msg-1"] } });
    const half = w.rt.begin({ origin: { kind: "person", source: "chat", ref: "thread-half", quote: "Half" },
      requester: { kind: "person", threadId: "thread-half" }, assignee: { botId: "ops", destination: { kind: "standing_thread", threadId: "thread-half" } },
      brief: "Half", level: "ask" });
    const halfChild = ok(enqueueFrom(w, half, { assignee: { botId: "dev", destination: { kind: "work_thread", threadId: "work-dev-half" } }, brief: "Keep running", reply: "none" }));
    w.runner.script(halfChild.id, hang());
    w.rt.end(half.id, { ok: true, text: "done alone" });
    await drain(w);
    expect(get(w, half.id).status).toBe("completed");
    expect(get(w, halfChild.id).status).toBe("running");
    w.clock.advance(31 * 24 * 60 * 60_000);
    const recent = w.rt.begin({ origin: { kind: "person", source: "chat", ref: "thread-recent", quote: "Recent" },
      requester: { kind: "person", threadId: "thread-recent" }, assignee: { botId: "ops", destination: { kind: "standing_thread", threadId: "thread-recent" } },
      brief: "Recent", level: "ask" });
    w.rt.end(recent.id, { ok: true, text: "quick" });
    expect(w.store.all()).toHaveLength(6);

    expect(w.rt.prune(t0 + 30 * 24 * 60 * 60_000)).toBe(2);
    expect(w.store.get(done.id)).toBeUndefined();
    expect(w.store.get(doneChild.id)).toBeUndefined();
    expect(w.store.get(parked.id)?.status).toBe("needs_input");
    expect(w.store.get(parked.id)?.cards).toEqual(["msg-1"]);
    expect(w.store.get(half.id)?.status).toBe("completed");
    expect(w.store.get(halfChild.id)?.status).toBe("running");
    expect(w.store.get(recent.id)?.status).toBe("completed");
    expect(w.rt.prune(t0 + 30 * 24 * 60 * 60_000)).toBe(0);
    invariants(w);
    expect(w.rt.answer(parked.id, CONNECTED)).toBe(true);
    await drain(w);
    expect(get(w, parked.id).status).toBe("completed");
    invariants(w);
  });

  it("R-S6 I7: a root's continued, parked and answered events replay to its status at every step", async () => {
    const w = world();
    const root = beginChief(w);
    const check = () => { for (const row of w.store.all()) expect(replayStatus(w.store.events(row.id))).toBe(row.status); };
    w.rt.end(root.id, { ok: true, text: "half", continue: { note: "Cap." } });
    expect(replayStatus(w.store.events(root.id))).toBe("queued");
    check();
    w.runner.script(root.id, needsInput("Connect GitHub", ["msg-1"]), complete("done"));
    await drain(w);
    expect(get(w, root.id).status).toBe("needs_input");
    expect(replayStatus(w.store.events(root.id))).toBe("needs_input");
    check();
    reopen(w);
    check();
    expect(w.rt.answer(root.id, CONNECTED)).toBe(true);
    expect(replayStatus(w.store.events(root.id))).toBe("queued");
    check();
    await drain(w);
    expect(get(w, root.id)).toMatchObject({ status: "completed", executions: 3 });
    check();
    expect(kinds(w, root.id)).toEqual(["enqueued", "started", "continued", "admitted", "started", "parked", "restart_reconciled", "answered", "admitted", "started", "settled", "reported"]);
    invariants(w);
  });
});

describe("§5 outward / §2 continuing in place", () => {
  const NO_PROGRESS = { okToolCalls: 0, toolCalls: 2 };
  const SAME_ERROR = "ENOENT: no such file or directory, open 'config.json'";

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
    const w = world({}, { outward: false });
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

  it("R-S11 continuations with no successful tool call or the same error each time keep going until the turn ends", async () => {
    const w = world();
    const root = beginChief(w);
    w.runner.script(root.id,
      continueTurn("still nothing", "Cap.", undefined, NO_PROGRESS),
      continueTurn("retrying", "Cap.", undefined, { okToolCalls: 0, errors: [SAME_ERROR] }),
      continueTurn("retrying again", "Cap.", undefined, { okToolCalls: 0, errors: [SAME_ERROR] }),
      complete("finished"));
    w.rt.end(root.id, { ok: true, text: "nothing yet", evidence: { okToolCalls: 0, errors: [SAME_ERROR] }, continue: { note: "Cap." } });
    await drain(w);
    expect(get(w, root.id)).toMatchObject({ status: "completed", result: "finished", executions: 5 });
    expect(kinds(w, root.id)).not.toContain("stalled");
    invariants(w);

    const v = world();
    const vroot = beginChief(v);
    const child = ok(enqueueFrom(v, vroot, workFor("dev", "Build")));
    v.runner.script("dev", continueTurn("spinning", "Cap.", "/h/1.md", NO_PROGRESS), continueTurn("still spinning", "Cap.", "/h/2.md", NO_PROGRESS), complete("built"));
    v.runner.script("chief", complete("reviewed"));
    v.rt.end(vroot.id, { ok: true, text: "" });
    await drain(v);
    expect(get(v, child.id)).toMatchObject({ status: "completed", result: "built" });
    expect(get(v, vroot.id)).toMatchObject({ status: "completed", result: "reviewed" });
    invariants(v);
  });

  it("R-S15 a queued continuation and a plain queued row wait for the host however long", async () => {
    const w = world();
    const root = beginChief(w);
    w.runner.setCanStart("chief", false);
    w.rt.end(root.id, { ok: true, text: "waiting for the computer", continue: { note: "The computer is taken. Continue when it is free." } });
    expect(get(w, root.id)).toMatchObject({ status: "queued", continuation: { note: "The computer is taken. Continue when it is free.", count: 1 } });
    const other = w.rt.begin({ origin: { kind: "person", source: "chat", ref: "thread-other", quote: "Other" },
      requester: { kind: "person", threadId: "thread-other" }, assignee: { botId: "ops", destination: { kind: "standing_thread", threadId: "thread-other" } },
      brief: "Other", level: "ask" });
    const child = ok(enqueueFrom(w, other, workFor("dev", "Never starts")));
    w.runner.setCanStart("dev", false);
    w.rt.end(other.id, { ok: true, text: "" });
    await drain(w);
    expect(get(w, child.id).status).toBe("queued");

    w.clock.advance(10 * 24 * 60 * 60_000);
    await drain(w);
    expect(get(w, root.id)).toMatchObject({ status: "queued", continuation: { count: 1 } });
    expect(get(w, root.id).outcome).toBeUndefined();
    expect(kinds(w, root.id)).not.toContain("stalled");
    expect(w.runner.runs(root.id)).toHaveLength(0);
    expect(get(w, child.id).status).toBe("queued");
    expect(get(w, other.id).status).toBe("waiting");
    invariants(w);

    w.runner.setCanStart("chief", true);
    w.runner.script(root.id, complete("done on the computer"));
    await drain(w);
    expect(w.runner.runs(root.id)).toHaveLength(1);
    expect(w.runner.runs(root.id)[0].input).toMatchObject({ turn: "continued", continuation: { note: "The computer is taken. Continue when it is free." } });
    expect(get(w, root.id)).toMatchObject({ status: "completed", result: "done on the computer", executions: 2 });
    invariants(w);
  });
});
