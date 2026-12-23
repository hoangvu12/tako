import { describe, expect, it } from "vite-plus/test";

import type { HandoffView } from "../coordinator.ts";
import type { BotRecord, Message } from "../store.ts";
import { ASSIGNMENT_READ_MAX_BYTES, createAssignmentControl, type AssignmentControlDeps } from "./assignment-control.ts";

const bot = (id: string, name: string) => ({ id, name }) as BotRecord;
const BOTS = new Map([["lead", bot("lead", "Lead")], ["coder", bot("coder", "Coder")], ["tester", bot("tester", "Tester")], ["other", bot("other", "Other")]]);

const node = (id: string, botId: string, threadId: string, patch: Partial<HandoffView> = {}): HandoffView => ({
  id, rootId: "root-1", threadId, botId, job: true, requester: { kind: "bot_turn", botId: "lead", threadId: "lead-chat" }, text: "", createdAt: 0, status: "running", result: "", reported: false, executions: 1,
  approvalGranted: false, helpers: [], unfinishedNewsIds: [], restarts: 0, mode: "work", reply: "resume", level: "auto", ...patch,
});
const text = (i: number, role: "user" | "bot", said: string): Message => ({ id: `m${i}`, role, kind: "text", text: said }) as Message;

function setup(nodes: HandoffView[], rows: Message[] = [], patch: Partial<AssignmentControlDeps> = {}) {
  const calls = { cancel: [] as Array<[string, string, string, boolean]>, restarted: [] as string[] };
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const control = createAssignmentControl({
    node: (id) => byId.get(id), name: (id) => BOTS.get(id)?.name, rows: () => rows, reachable: () => true, readable: () => true,
    restart: () => true,
    cancel: (id, reason, by, byItsRequester) => { calls.cancel.push([id, reason, by.kind === "bot" ? by.name : "the person", byItsRequester]); },
    ...patch,
  });
  return { control, calls };
}

const lead = { sender: BOTS.get("lead")!, threadId: "lead-chat" };
const tree = () => [
  node("root-1", "lead", "lead-chat", { status: "source" }),
  node("work-1", "coder", "coder-work", { parentId: "root-1" }),
  node("work-2", "tester", "tester-work", { parentId: "work-1" }),
  node("work-3", "other", "other-work", { parentId: "root-9" }),
];

describe("assignment_control reaches only work the asker handed out", () => {
  it("refuses a job outside the work the asker handed out and reaches one handed on under its own", () => {
    const { control } = setup(tree(), [text(0, "bot", "working")]);
    expect(control.read(lead, { id: "work-3" })).toMatchObject({ status: 403 });
    expect(control.read(lead, { id: "nope-1" })).toMatchObject({ status: 404 });
    expect(control.read(lead, { id: "work-2" })).toMatchObject({ status: 200 });
    expect(control.restart(lead, { id: "work-3", message: "hi" })).toMatchObject({ status: 403 });
    expect(control.cancel(lead, { id: "work-3" })).toMatchObject({ status: 403 });
  });

  it("refuses to read a conversation whose audience is not the asker's", () => {
    const { control } = setup(tree(), [], { readable: () => false });
    expect(control.read(lead, { id: "work-1" })).toMatchObject({ status: 403, error: expect.stringContaining("coordinate_bots") });
  });
});

describe("assignment_control read", () => {
  it("shows ten messages newest first and pages back with before; activity adds the steps from the start", () => {
    const rows = [text(0, "user", "Build the export"), { id: "m1", role: "bot", kind: "activity", tool: { name: "Bash", ok: true, output: "npm test" } } as Message,
      ...Array.from({ length: 11 }, (_, i) => text(i + 2, "bot", `Step ${i + 2}`))];
    const { control } = setup(tree(), rows);
    const first = control.read(lead, { id: "work-1" }).text!;
    expect(first).toContain("[12] @Coder: Step 12");
    expect(first.indexOf("[12]")).toBeLessThan(first.indexOf("[11]"));
    expect(first).not.toContain("[2]");
    expect(first).toContain("Older: before=3.");
    const older = control.read(lead, { id: "work-1", before: 3 }).text!;
    expect(older).toMatch(/\[2\] @Coder: Step 2\n\[0\] person: Build the export\nThat is the start\./);
    expect(control.read(lead, { id: "work-1", view: "activity", after: -1 }).text).toMatch(/\[0\] person: Build the export\n\[1\] step: Bash\nnpm test\n\[2\][\s\S]*More: after=9\./);
  });

  it("never returns more than the byte cap", () => {
    const rows = Array.from({ length: 100 }, (_, i) => text(i, "bot", "字".repeat(1_900)));
    const { control } = setup(tree(), rows);
    const page = control.read(lead, { id: "work-1" }).text!;
    expect(Buffer.byteLength(page)).toBeLessThanOrEqual(ASSIGNMENT_READ_MAX_BYTES);
    expect(page).toMatch(/Older: before=\d+\.$/);
  });
});

describe("assignment_control restart", () => {
  it("starts a running turn again with the message, and says why one that is over is not", () => {
    const { control, calls } = setup([...tree(), node("work-4", "tester", "tester-2", { parentId: "root-1", status: "completed" })], [], { restart: (id, note) => id === "work-1" && calls.restarted.push(note) > 0 });
    expect(control.restart(lead, { id: "work-1", message: "Start over" })).toMatchObject({ status: 200 });
    expect(calls.restarted).toEqual([expect.stringMatching(/restart of job work-1[\s\S]*"Start over"/)]);
    expect(control.restart(lead, { id: "work-4", message: "More" })).toMatchObject({ status: 409, error: expect.stringContaining('coordinate_bots job "work-4"') });
  });
});

describe("assignment_control cancel", () => {
  it("withdraws its own job quietly, stops one further down so its requester hears, and leaves finished work alone", () => {
    const nodes = tree();
    nodes.push(node("work-6", "tester", "tester-4", { parentId: "root-1", status: "completed" }));
    const { control, calls } = setup(nodes);
    expect(control.cancel(lead, { id: "work-1", reason: "Run fewer" }).text).toContain("Nothing comes back from it.");
    expect(control.cancel(lead, { id: "work-2" }).text).toContain("@Coder, which handed it out, hears it was stopped.");
    expect(calls.cancel).toEqual([["work-1", "Run fewer", "Lead", true], ["work-2", "Cancelled by @Lead", "Lead", false]]);
    expect(control.cancel(lead, { id: "work-6" }).text).toContain("keeps its result");
    expect(calls.cancel).toHaveLength(2);
  });
});
