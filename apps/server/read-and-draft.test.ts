import { describe, expect, it, vi } from "vite-plus/test";

import { createReadAndDraft, draftReply, READ_AND_DRAFT_REFUSAL } from "./read-and-draft.ts";
import type { AppCall } from "../../packages/shared/app-calls.ts";
import type { RoutineRun } from "./routines.ts";

const call = (slug: string, args: Record<string, unknown> = {}, effect: AppCall["app"]["effect"] = "read"): AppCall => {
  const [id, action] = slug.split("/") as [string, string];
  return { slug, arguments: args, app: { id, action, label: action, effect, account: "a", connectedAt: 1, version: "1" } };
};
const run = (access?: "read-and-draft"): RoutineRun => ({
  id: "r1", routineId: "watch", routineName: "Keep an eye on my day", target: "bot", botId: "chief", runOn: "here", scheduledFor: 0, status: "running",
  manual: false, createdAt: 0, threadId: "run-thread", checkKey: "chk-1", ...(access ? { access } : {}),
});

function fence(access: "read-and-draft" | null = "read-and-draft") {
  const decided: unknown[] = [];
  const drafted: string[] = [];
  const respond = vi.fn(async () => "rejected" as const);
  const gate = createReadAndDraft({
    runFor: (threadId) => (threadId === "run-thread" ? run(access ?? undefined) : null),
    adapter: () => ({ respondToRequest: respond, interruptTurn: vi.fn(async () => {}) }) as never,
    stale: () => false, decide: (row) => decided.push(row), release: () => {},
    mayDraft: (_key, threadId, to) => threadId === "t-ada" && to === "ada@x.test" && !drafted.includes(threadId),
    drafted: (_key, threadId) => drafted.push(threadId),
  });
  return { gate, decided, drafted, respond };
}
const bot = { id: "chief", name: "Chief", modelSelection: { instanceId: "claude" } };

describe("what a read-and-draft run may do through the connected apps", () => {
  it("reads Gmail and Google Calendar, and nothing else", () => {
    const { gate, decided } = fence();
    const refuses = (...given: Parameters<typeof call>) => gate.refusesAppCall(bot, "run-thread", call(...given));
    expect(refuses("gmail/gmail_search_email")).toBe(false);
    expect(refuses("googlecalendar/google_calendar_list_events")).toBe(false);
    expect(decided).toEqual([]);
    expect(refuses("gmail/gmail_send_email", {}, "write")).toBe(true);
    expect(refuses("gmail/gmail_search_email", {}, "write")).toBe(true);
    expect(refuses("googlecalendar/create_google_calendar_event", {}, "write")).toBe(true);
    expect(refuses("slack/slack_get_message")).toBe(true);
    expect(gate.refusesConnecting(bot, "run-thread")).toBe(true);
    expect(gate.refusesConnecting(bot, "main-chat")).toBe(false);
  });

  it("a draft must reply in one thread to one person, with nobody else on it", () => {
    expect(draftReply({ thread_id: "t", receiver: ["a@x.test"], body: "hi" })).toEqual({ threadId: "t", to: "a@x.test" });
    expect(draftReply({ receiver: "a@x.test" })).toBeNull();
    expect(draftReply({ thread_id: "t", receiver: ["a@x.test"], cc: ["b@x.test"] })).toBeNull();
    expect(draftReply({ thread_id: "t", bcc: "b@x.test" })).toBeNull();
    expect(draftReply({ thread_id: "t", receiver: ["a@x.test", "b@x.test"] })).toBeNull();
    expect(draftReply({ thread_id: "t", receiver: "a@x.test, b@x.test" })).toBeNull();
    expect(draftReply({ thread_id: "t", attachments: [{ file: "x" }] })).toBeNull();
    expect(draftReply({ thread_id: "t", cc: [] })).toEqual({ threadId: "t" });
  });
});

describe("the fence around a read-and-draft run", () => {
  it("holds only in a read-and-draft run's own conversation", () => {
    expect(fence().gate.confines("run-thread")).toBe(true);
    expect(fence().gate.confines("main-chat")).toBe(false);
    expect(fence(null).gate.confines("run-thread")).toBe(false);
  });

  it("refuses every request there outright, with no card, and leaves other conversations alone", async () => {
    const { gate, decided, respond } = fence();
    const say = vi.fn();
    const event = { type: "request.opened", threadId: "run-thread", requestId: "q1", requestType: "permission", tool: "WebSearch", summary: "Search the web" } as never;
    expect(gate.answers(event, bot, say)).toBe(true);
    await vi.waitFor(() => expect(respond).toHaveBeenCalledWith("run-thread", "q1", { behavior: "deny", message: READ_AND_DRAFT_REFUSAL }));
    expect(say.mock.calls[0]![0]).toMatchObject({ kind: "activity", tool: { ok: false } });
    expect(decided).toEqual([expect.objectContaining({ decision: "auto-denied", rule: "read-and-draft", tool: "WebSearch" })]);
    expect(gate.answers({ ...(event as object), threadId: "main-chat" } as never, bot, say)).toBe(false);
  });

  it("lets it reach only conversation reads, its own results, hooks, the relay and its own sends of Tako's routes", () => {
    const { gate } = fence();
    for (const route of [["GET", "/api/internal/session-search"], ["POST", "/api/internal/hook"], ["POST", "/api/internal/connectors/mcp"], ["POST", "/api/internal/send-message"]]) {
      expect(gate.refusesRoute(bot, "run-thread", route[0]!, route[1]!)).toBe(false);
    }
    for (const route of [["POST", "/api/internal/coordinate"], ["POST", "/api/internal/memory"], ["POST", "/api/internal/options-card"], ["POST", "/api/internal/trigger-requests"], ["POST", "/api/internal/waits"], ["GET", "/api/internal/waits"], ["POST", "/api/internal/waits/cancel"]]) {
      expect(gate.refusesRoute(bot, "run-thread", route[0]!, route[1]!)).toBe(true);
    }
    expect(gate.refusesRoute(bot, "main-chat", "POST", "/api/internal/memory")).toBe(false);
  });

  it("counts a reply draft once it starts, so the same thread is never drafted twice and a call that never started may be made again", () => {
    const { gate, drafted } = fence();
    const draft = (thread: string) => call("gmail/gmail_create_draft", { thread_id: thread, receiver: ["ada@x.test"] }, "write");
    expect(gate.refusesAppCall(bot, "run-thread", draft("t-ada"))).toBe(false);
    expect(gate.refusesAppCall(bot, "run-thread", draft("t-ada"))).toBe(false);
    expect(gate.claimDraft("run-thread", draft("t-ada"))).toBe(true);
    expect(drafted).toEqual(["t-ada"]);
    expect(gate.claimDraft("run-thread", draft("t-ada"))).toBe(false);
    expect(gate.refusesAppCall(bot, "run-thread", draft("t-ada"))).toBe(true);
    expect(gate.refusesAppCall(bot, "run-thread", draft("t-other"))).toBe(true);
    expect(gate.refusesAppCall(bot, "main-chat", call("gmail/gmail_send_email", {}, "write"))).toBe(false);
  });
});
