import { describe, expect, it } from "vite-plus/test";

import { OWN_TOOL_STEP_PATH } from "../permissions/own-tool.ts";
import { callTool, type ToolCallContext } from "./agents-call.ts";
import { secretInInstructions } from "./agents-call-triggers.ts";

function context(answers: { api?: unknown; response?: { ok: boolean; status: number; body: Record<string, unknown> } } = {}) {
  const calls: Array<{ path: string; body?: unknown }> = [];
  const client = {
    api: async (path: string) => { calls.push({ path }); return answers.api ?? {}; },
    apiResponse: async (path: string, init: RequestInit) => {
      if (path === OWN_TOOL_STEP_PATH) return { ok: true, status: 200, body: {} };
      calls.push({ path, body: JSON.parse(String(init.body)) });
      return answers.response ?? { ok: true, status: 201, body: { resultId: "t-1", summary: "When an email arrives in Gmail from acme.com, Scout follows: Draft." } };
    },
  };
  return { calls, context: { botId: "scout", threadId: "thread-1", depth: 0, externalRuntime: false, client } as unknown as ToolCallContext };
}

describe("a schedule's confirmation, in the person's words", () => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(Date.now());
  const nextRunAt = Date.parse(`${today}T03:30:00Z`) + 86_400_000;
  const applied = (action: string) => context({ response: { ok: true, status: 201, body: {
    result: { resultId: "r-1" }, nextRunAt, timeZone: "Asia/Calcutta",
    summary: `${action === "create" ? "Create routine" : "Update routine"} “AI news” · weekdays at 9:00 India time · Bot’s current model, where it usually works · no run limit`,
  } } });
  const schedule = { type: "weekly", time: "09:00", weekdays: ["monday", "tuesday", "wednesday", "thursday", "friday"] };

  it("asks for what was assumed, with the time zone as people say it and the first run in words", async () => {
    const result = await callTool("create_trigger", { when: "schedule", name: "AI news", instructions: "Send five bullets of AI news.", schedule }, applied("create").context);
    expect(result.isError).toBeUndefined();
    expect(result.text).not.toContain("Asia/Calcutta");
    expect(result.text).toMatch(/tell the person what you set up and what you assumed: when it runs, saying the time zone as "India time", never as a zone id; where its results will appear \(here in this chat\); what each run covers; that the first run is tomorrow \(\w+, \w+ \d+\) at 9:00 AM India time; and that they can change, pause or stop it by saying so here\.$/);
  });

  it("says a routine set up for another bot reports in that bot's own chat, not this one", async () => {
    const result = await callTool("create_trigger", { when: "schedule", name: "AI news", instructions: "Send five bullets of AI news.", schedule, for_bot_id: "other-bot" }, applied("create").context);
    expect(result.text).toContain("where its results will appear (in that bot's own chat);");
    expect(result.text).not.toContain("here in this chat");
  });

  it("says what changed and the next run for an update, and one sentence for the rest", async () => {
    const update = await callTool("manage_trigger", { trigger_id: "r-1", action: "update", changes: { schedule } }, applied("update").context);
    expect(update.text).toMatch(/Tell the person in one plain sentence what changed, saying the time zone as "India time", and that the next run is tomorrow/);
    const paused = await callTool("manage_trigger", { trigger_id: "r-1", action: "pause" }, context({ response: { ok: true, status: 201, body: { result: { resultId: "r-1" }, nextRunAt: null, timeZone: "Asia/Calcutta" } } }).context);
    expect(paused.text).toMatch(/Tell the person in one sentence what will happen\.$/);
    const hook = await callTool("create_trigger", { when: "webhook", name: "Website leads", instructions: "Add the lead to the sheet." }, context({ response: { ok: true, status: 201, body: { result: { resultId: "r-2" }, nextRunAt: null } } }).context);
    expect(hook.text).toMatch(/what will happen, and that they can change, pause or stop it by saying so here\.$/);
  });
});

describe("the trigger tool's actions", () => {
  it("updates with the fields to change at the top level, and refuses what an action cannot take, before anything is sent", async () => {
    const { calls, context: ctx } = context();
    await callTool("trigger", { action: "update", trigger_id: "t-1", name: "Inbox", run_on: null }, ctx);
    expect(calls[0]!.body).toEqual({ fromBotId: "scout", fromThreadId: "thread-1", action: "update", triggerId: "t-1", changes: { name: "Inbox" } });
    const refused = context();
    const text = async (args: Record<string, unknown>) => (await callTool("trigger", args, refused.context)).text;
    expect(await text({ action: "update", trigger_id: "t-1" })).toBe("The update action needs at least one supported field to change.");
    expect(await text({ action: "update", trigger_id: "t-1", when: "schedule", name: "A" })).toBe("when applies only to action=create.");
    expect(await text({ action: "pause", trigger_id: "t-1", name: "A" })).toBe("The pause action changes no fields; send them with action=update.");
    expect(await text({ action: "delete", trigger_id: "t-1" })).toBe("trigger does not delete: call delete_trigger with the trigger_id.");
    expect(await text({ action: "pause" })).toBe("trigger action=pause needs the trigger_id from trigger_info.");
    expect(await text({ action: "create", trigger_id: "t-1", when: "webhook", name: "A", instructions: "B" })).toBe("trigger_id is for a trigger that exists; leave it out to create one.");
    expect(await text({ trigger_id: "t-1" })).toContain("trigger needs action: create, or update, pause, resume or run_now");
    const deletes = async (args: Record<string, unknown>) => (await callTool("delete_trigger", args, refused.context)).text;
    expect(await deletes({})).toBe("delete_trigger needs the trigger_id from trigger_info.");
    expect(await deletes({ trigger_id: "t-1", schedule: { type: "daily", time: "09:00" } })).toBe("delete_trigger takes only trigger_id and for_bot_id.");
    expect((await callTool("trigger_info", { action: "delete" }, refused.context)).text).toBe("trigger_info action is list or usage.");
    expect(refused.calls).toEqual([]);
  });

  it("lists triggers by action", async () => {
    const listed = context({ api: { now: "2026-10-29T09:00:00Z", timeZone: "UTC", triggers: [] } });
    expect((await callTool("trigger_info", { action: "list", for_bot_id: "helper" }, listed.context)).text).toContain("This bot has no triggers.");
    expect(listed.calls[0]!.path).toBe("/api/internal/triggers?fromBotId=scout&fromThreadId=thread-1&forBotId=helper");
  });
});

describe("delete_trigger", () => {
  it("deletes one trigger, its own or another bot's in the section, and nothing else", async () => {
    const { calls, context: ctx } = context();
    const result = await callTool("delete_trigger", { trigger_id: " t-1 ", for_bot_id: "helper" }, ctx);
    expect(result.text).toContain("Applied delete to trigger t-1 (trigger id t-1). It applied at once");
    expect(calls).toEqual([
      { path: "/api/internal/trigger-requests", body: { fromBotId: "scout", fromThreadId: "thread-1", action: "delete", triggerId: "t-1", forBotId: "helper" } },
      { path: "/api/internal/triggers?fromBotId=scout&fromThreadId=thread-1&triggerId=t-1&forBotId=helper" },
    ]);
  });
});

describe("schedule triggers", () => {
  it("takes a once schedule that also names its timezone, keeping only the instant", async () => {
    const { calls, context: ctx } = context();
    const result = await callTool("create_trigger", { when: "schedule", name: "Stretch", instructions: "Say: Time to stretch",
      schedule: { type: "once", at: "2099-11-07T13:34:00+00:00", timeZone: "UTC" } }, ctx);
    expect(result.isError).toBeUndefined();
    expect(JSON.stringify(calls[0]!.body)).toContain(JSON.stringify({ type: "once", at: "2099-11-07T13:34:00+00:00" }));
    expect(JSON.stringify(calls[0]!.body)).not.toContain("timeZone");
  });

  it("passes a weekly time in the zone the person named for the harness to check", async () => {
    const { calls, context: ctx } = context();
    const result = await callTool("create_trigger", { when: "schedule", name: "Invoice chaser", instructions: "Chase unpaid invoices",
      schedule: { type: "weekly", time: "10:00", weekdays: ["mon", "tue", "wed", "thu", "fri"], timeZone: " Europe/London " } }, ctx);
    expect(result.isError).toBeUndefined();
    expect(JSON.stringify(calls[0]!.body)).toContain(JSON.stringify({ type: "weekly", time: "10:00", weekdays: ["monday", "tuesday", "wednesday", "thursday", "friday"], timeZone: "Europe/London" }));
  });
});


describe("what runs on its own, in one list", () => {
  function routed(replies: Record<string, { ok: boolean; status: number; body: Record<string, unknown> }>) {
    const calls: string[] = [];
    const client = {
      api: async (path: string) => { calls.push(path); return { now: "2026-11-20T09:00:00Z", timeZone: "Asia/Kolkata", triggers: [{ id: "r-1", name: "Support inbox" }] }; },
      apiResponse: async (path: string) => { calls.push(path); return replies[path] ?? { ok: false, status: 404, body: {} }; },
    };
    return { calls, ctx: { botId: "scout", threadId: "thread-1", depth: 0, externalRuntime: false, client } as unknown as ToolCallContext };
  }

  it("adds the bot's background jobs and its waits in every chat after its automations", async () => {
    const { ctx } = routed({
      "/api/internal/jobs": { ok: true, status: 200, body: { text: "- Deals group watch (id j-1): running" } },
      "/api/internal/waits/all": { ok: true, status: 200, body: { text: "- w-1 · the pricing page · until it shows $12" } },
    });
    const text = (await callTool("trigger_info", { action: "list" }, ctx)).text;
    expect(text).toContain("Support inbox");
    expect(text).toContain("Background jobs (background_job):\n- Deals group watch (id j-1): running");
    expect(text).toContain("Waits, in every chat (wait_until):\n- w-1 · the pricing page");
  });

  it("leaves out a part this turn may not read instead of calling it empty, and asks nothing more for one trigger", async () => {
    const refused = routed({ "/api/internal/jobs": { ok: false, status: 403, body: { error: "not in this chat" } } });
    const text = (await callTool("trigger_info", { action: "list" }, refused.ctx)).text;
    expect(text).not.toContain("Background jobs");
    expect(text).not.toContain("Waits");
    const one = routed({});
    await callTool("trigger_info", { action: "list", trigger_id: "r-1" }, one.ctx);
    expect(one.calls).toEqual(["/api/internal/triggers?fromBotId=scout&fromThreadId=thread-1&triggerId=r-1"]);
  });
});

describe("a test run", () => {
  it("asks for a run that sends nothing, and refuses test on any other action", async () => {
    const { calls, context: ctx } = context();
    const started = await callTool("trigger", { action: "run_now", trigger_id: "r-1", test: true }, ctx);
    expect(calls[0]!.body).toEqual({ fromBotId: "scout", fromThreadId: "thread-1", action: "run_now", triggerId: "r-1", test: true });
    expect(started.text).toContain("Started a test run of trigger r-1");
    expect((await callTool("trigger", { action: "pause", trigger_id: "r-1", test: true }, ctx)).text).toBe("test applies only to action=run_now.");
  });

  it("sends a webhook's sample through its real steps, and passes on a refused dry run", async () => {
    const lead = { email: "maya@loomware.co", name: "Maya" };
    const { calls, context: ctx } = context();
    const sent = await callTool("trigger", { action: "run_now", trigger_id: "w-1", payload: lead }, ctx);
    expect(calls[0]!.body).toEqual({ fromBotId: "scout", fromThreadId: "thread-1", action: "run_now", triggerId: "w-1", payload: lead });
    expect(sent.text).toContain("Sent your sample to trigger w-1: it runs its real steps");
    const refusal = "Nothing ran: a webhook's run_now runs its real steps on a sample, never a dry run. Call trigger action=run_now again with this trigger_id and payload.";
    const { context: refused } = context({ response: { ok: false, status: 400, body: { error: refusal } } });
    const result = await callTool("trigger", { action: "run_now", trigger_id: "w-1", test: true }, refused);
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining(refusal) });
    expect(result.text).not.toContain("Started a test run");
    expect((await callTool("trigger", { action: "pause", trigger_id: "w-1", payload: lead }, refused)).text).toBe("payload applies only to action=run_now on a webhook.");
  });
});

describe("usage in the trigger tools", () => {
  const recorder = (body: Record<string, unknown>) => {
    const calls: Array<{ path: string; method?: string; body?: unknown }> = [];
    const client = {
      api: async () => ({}),
      apiResponse: async (path: string, init: RequestInit) => {
        calls.push({ path, method: init.method, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) });
        return { ok: true, status: 200, body };
      },
    };
    return { calls, ctx: { botId: "scout", threadId: "thread-1", depth: 0, externalRuntime: false, client } as unknown as ToolCallContext };
  };

  it("reads what the automations used", async () => {
    const { calls, ctx } = recorder({ basis: "usd", automations: [{ name: "Poller", last7Days: { runs: 90, usd: 3 } }], note: "Most used first." });
    const result = await callTool("trigger_info", { action: "usage" }, ctx);
    expect(calls[0]!.path).toBe("/api/internal/trigger-usage?fromBotId=scout&fromThreadId=thread-1");
    expect(result.text).toContain("approximate dollars");
    expect(result.text).toContain("Poller");
  });
});

describe("a schedule's plain check in the trigger tool", () => {
  it("sends check as the routine's probe, with continuity on by default", async () => {
    const { calls, context: ctx } = context();
    await callTool("trigger", { action: "create", when: "schedule", name: "Group watch", instructions: "Tell me what is new.",
      schedule: { type: "interval", every_minutes: 30 }, check: { kind: "script", says: "New orders", code: " return 1; " } }, ctx);
    expect((calls[0]!.body as { routine: unknown }).routine).toMatchObject({ continuity: true, probe: { kind: "script", url: "", says: "New orders", code: "return 1;" } });
    await callTool("trigger", { action: "create", when: "schedule", name: "Status", instructions: "Tell me.", continuity: false,
      schedule: { type: "interval", every_minutes: 30 }, check: { kind: "page", url: "https://status.example/", selector: "#state" } }, ctx);
    expect((calls.filter((call) => call.body)[1]!.body as { routine: unknown }).routine).toMatchObject({ continuity: false, probe: { kind: "page", url: "https://status.example/", selector: "#state" } });
  });

  it("keeps a script's post", async () => {
    const { calls, context: ctx } = context();
    await callTool("trigger", { action: "create", when: "schedule", name: "Prices", instructions: "Post the prices.",
      schedule: { type: "interval", every_minutes: 60 }, check: { kind: "script", says: "New orders", code: "return 1;", post: true } }, ctx);
    expect((calls[0]!.body as { routine: unknown }).routine).toMatchObject({ probe: { kind: "script", url: "", code: "return 1;", post: true } });
  });

  it("removes a check with clear_check and refuses a check without what it reads", async () => {
    const { calls, context: ctx } = context();
    await callTool("trigger", { action: "update", trigger_id: "r-1", clear_check: true }, ctx);
    expect((calls[0]!.body as { changes: unknown }).changes).toEqual({ probe: null });
    expect((await callTool("trigger", { action: "update", trigger_id: "r-1", check: { kind: "script" } }, ctx)).text).toContain("needs code");
    expect((await callTool("trigger", { action: "update", trigger_id: "r-1", check: { kind: "feed" } }, ctx)).text).toContain("needs url");
    expect((await callTool("trigger", { action: "create", when: "webhook", name: "A", instructions: "B", check: { kind: "feed", url: "https://a.example/f" } }, ctx)).text).toContain("takes no check");
  });

  it("passes a script check's save_to and the chain links, and gives a routine that only runs after others a daily check", async () => {
    const { calls, context: ctx } = context();
    await callTool("trigger", { action: "create", when: "schedule", name: "Digest", instructions: "Summarise what the scraper found.",
      after: ["r-1"], read_from: "r-2", hand_to: { bot_id: "b-1" } }, ctx);
    const routine = (calls[0]!.body as { routine: Record<string, unknown> }).routine;
    expect(routine.chain).toEqual({ readFrom: ["r-2"], after: ["r-1"], handTo: { botId: "b-1" } });
    expect(routine.schedule).toMatchObject({ type: "interval", everyMinutes: 1440 });
    await callTool("trigger", { action: "create", when: "schedule", name: "Prices", instructions: "Save the prices.",
      schedule: { type: "interval", every_minutes: 60 }, check: { kind: "script", says: "New orders", code: "return 1;", save_to: "reports/p.md", save_mode: "append" } }, ctx);
    expect((calls.filter((call) => call.body)[1]!.body as { routine: unknown }).routine).toMatchObject({ probe: { saveTo: "reports/p.md", saveMode: "append" } });
    await callTool("trigger", { action: "update", trigger_id: "r-3", clear_chain: true }, ctx);
    expect((calls.filter((call) => call.body)[2]!.body as { changes: unknown }).changes).toEqual({ chain: null });
    expect((await callTool("trigger", { action: "update", trigger_id: "r-3", hand_to: {} }, ctx)).text).toContain('hand_to must be {"bot_id"');
    expect((await callTool("trigger", { action: "update", trigger_id: "r-3", after: ["a"], clear_chain: true }, ctx)).text).toContain("not both");
    expect((await callTool("trigger", { action: "create", when: "webhook", name: "A", instructions: "B", after: ["r-1"] }, ctx)).text).toContain("takes no after");
  });
});

describe("secrets in an automation's words", () => {
  it.each([
    "Read https://nitter.example.test/smm/rss?key=k3yS3cretValue99 and draft a promo.",
    "Call https://api.example.test/v1/feed?limit=5&access_token=abcdef123456 each morning.",
    "Use the token sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 to check.",
    "Log in with password=hunter2hunter2 and read the dashboard.",
  ])("finds one: %s", (text) => expect(secretInInstructions(text)).toBe(true));

  it.each([
    "Open the feed link saved as 'Nitter feed link' and draft a promo.",
    "Read https://news.ycombinator.com/item?id=4242 and send me the top story.",
    "Read https://nitter.example.test/smm/rss?key=•••••• (saved as Nitter feed) and draft a promo.",
  ])("leaves plain words and masked values: %s", (text) => expect(secretInInstructions(text)).toBe(false));

  it("refuses a create or update that would show the secret on the card, before anything is sent", async () => {
    const { calls, context: ctx } = context();
    const updated = await callTool("trigger", { action: "update", trigger_id: "r-1", instructions: "Read https://x.test/rss?key=k3yS3cretValue99." }, ctx);
    expect(updated.isError).toBe(true);
    expect(updated.text).toContain("Save the secret first with request_credential");
    const made = await callTool("trigger", { action: "create", when: "schedule", name: "Feed", instructions: "Read https://x.test/rss?token=k3yS3cretValue99.",
      schedule: { type: "interval", every_minutes: 1440 } }, ctx);
    expect(made.isError).toBe(true);
    expect(calls).toEqual([]);
  });
});

describe("an automation that is the bot's own idea", () => {
  const asked = { action: "create", when: "schedule", name: "Monday price check", instructions: "Check the supplier prices.", schedule: { type: "weekly", time: "08:00", weekdays: ["monday"] } };

  it("is sent as a suggestion, and the bot reads that nothing is set up", async () => {
    const { calls, context: ctx } = context({ response: { ok: true, status: 201, body: { state: "suggested" } } });
    const offered = await callTool("trigger", { ...asked, suggest: true }, ctx);
    expect(calls).toEqual([{ path: "/api/internal/trigger-requests", body: expect.objectContaining({ action: "create", suggest: true }) }]);
    expect(offered.text).toMatch(/^Nothing is set up yet:/);
  });

  it("cannot be offered for a webhook, for another bot, with a script check, or as a change to one that exists", async () => {
    const { calls, context: ctx } = context();
    const { schedule: _schedule, ...untimed } = asked;
    for (const args of [{ ...untimed, when: "webhook" }, { ...asked, for_bot_id: "other" }, { ...asked, check: { kind: "script", says: "New orders", code: "return 1;" } }, { action: "update", trigger_id: "t-1", name: "A" }]) {
      expect((await callTool("trigger", { ...args, suggest: true }, ctx)).isError, JSON.stringify(args)).toBe(true);
    }
    expect(calls).toEqual([]);
  });
});

describe("fields an AI sends as null because it does not use them", () => {
  it("creates an interval automation as if they were left out", async () => {
    const { calls, context: ctx } = context();
    const made = await callTool("trigger", { action: "create", when: "schedule", name: "Inbox", instructions: "Check the inbox.", overlap: null, payload: null,
      schedule: { type: "interval", every_minutes: 30, weekdays: null, starts_at: null, anchorAt: null, ends_at: null, endsAt: null } }, ctx);
    expect(made.isError, made.text).toBeUndefined();
    expect(calls[0]!.body).toMatchObject({ routine: { schedule: { type: "interval", everyMinutes: 30 } } });
    expect(calls[0]!.body).not.toHaveProperty("routine.schedule.weekdays");
    expect(calls[0]!.body).not.toHaveProperty("routine.overlap");
  });

  it.each([{ window: { start: null, end: null } }, { window: { start: null, end: null }, all_day: true }, { window_start: null, window_end: null, window: { start: null, end: null } }])("creates an interval automation that runs all day from %j", async (unused) => {
    const { calls, context: ctx } = context();
    const made = await callTool("trigger", { action: "create", when: "schedule", name: "Inbox", instructions: "Check the inbox.",
      schedule: { type: "interval", every_minutes: 30, ...unused } }, ctx);
    expect(made.isError, made.text).toBeUndefined();
    expect((calls[0]!.body as { routine: { schedule: { window?: unknown } } }).routine.schedule.window ?? null).toBeNull();
  });

  it("still refuses a time window with only one end", async () => {
    const { calls, context: ctx } = context();
    const refused = await callTool("trigger", { action: "create", when: "schedule", name: "Inbox", instructions: "Check the inbox.",
      schedule: { type: "interval", every_minutes: 30, window: { start: null, end: "17:00" } } }, ctx);
    expect(refused).toMatchObject({ isError: true, text: expect.stringContaining('needs both "window_start" and "window_end"') });
    expect(calls).toEqual([]);
  });

  it.each([{ action: "pause" }, { action: "update", name: "Inbox" }, { action: "run_now" }])("runs $action without a sample", async (args) => {
    const { calls, context: ctx } = context();
    const done = await callTool("trigger", { ...args, trigger_id: "t-1", payload: null, overlap: null }, ctx);
    expect(done.isError, done.text).toBeUndefined();
    expect(calls[0]!.body).toMatchObject({ action: args.action, triggerId: "t-1" });
    expect(calls[0]!.body).not.toHaveProperty("payload");
  });
});

it("refuses webhook event names on an app event instead of dropping them", async () => {
  const { calls, context: ctx } = context();
  const refused = await callTool("trigger", { action: "create", when: "app_event", name: "Mail", instructions: "Draft a reply.",
    event: { app: "gmail", event: "new_email" }, webhook_event_types: ["push"] }, ctx);
  expect(refused).toMatchObject({ isError: true, text: "webhook_event_types applies only to when=webhook." });
  expect(calls).toEqual([]);
});

describe("what looks wrong with a bot's automations", () => {
  const triggers = [
    { id: "t-1", name: "Send invoices", kind: "schedule" },
    { id: "r-9", name: "Dentist call", kind: "schedule", concern: "nothing left to run" },
  ];

  it("is named after a create, for the bot to tell the person and ask", async () => {
    const { calls, context: ctx } = context({ api: { triggers } });
    const made = await callTool("trigger", { action: "create", when: "schedule", name: "Send invoices", instructions: "Remind me to send invoices.",
      schedule: { type: "interval", every_minutes: 1440 } }, ctx);
    expect(calls.at(-1)!.path).toBe("/api/internal/triggers?fromBotId=scout&fromThreadId=thread-1");
    expect(made.text).toContain('Worth a look: "Dentist call" (trigger_id r-9): nothing left to run.');
    expect(made.text).toContain("Change and delete nothing because of this list");
  });

  it("is named under a listing, which says nothing when all is well", async () => {
    expect((await callTool("trigger_info", { action: "list" }, context({ api: { triggers } }).context)).text).toContain("Worth a look:");
    expect((await callTool("trigger_info", { action: "list" }, context({ api: { triggers: [triggers[0]] } }).context)).text).not.toContain("Worth a look");
  });
});
