import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { ModelCatalog, ProviderInstance, RuntimeEvent, RuntimeEventListener, SendTurnInput } from "./contracts.ts";
import { EventBus } from "./harness/bus.ts";
import { CONTINUE_AT_NORMAL_SPEED, TurnFallback, refusesModel, type QuickRoute } from "./turn-fallback.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { routeDirectTurn } from "./turn-route.ts";

const CHATGPT_REFUSAL = 'unexpected status 400 Bad Request: {"type":"invalid_request_error","message":"The \'gpt-5.4-mini\' model is not supported when using Codex with a ChatGPT account."}';

type Emit = (type: string, extra?: Record<string, unknown>) => void;
type Play = (emit: Emit) => void;

/** An engine whose nth sendTurn plays the nth script, after sendTurn has answered, as real adapters do. */
function engine(scripts: Play[]) {
  const listeners = new Set<RuntimeEventListener>();
  const sent: SendTurnInput[] = [];
  const interrupted: string[] = [];
  const adapter = {
    provider: "codex",
    onEvent: (listener: RuntimeEventListener) => { listeners.add(listener); return () => listeners.delete(listener); },
    sendTurn: async (input: SendTurnInput) => {
      sent.push(input);
      const turnId = `turn-${sent.length}`;
      const play = scripts[sent.length - 1];
      const emit: Emit = (type, extra = {}) => {
        for (const listener of listeners) {
          listener({ eventId: `${turnId}-${type}`, provider: "codex", threadId: input.threadId, turnId, createdAt: "2026-10-23T00:00:00Z", type, ...extra } as RuntimeEvent);
        }
      };
      setImmediate(() => play?.(emit));
      return { turnId };
    },
    interruptTurn: async (threadId: string) => { interrupted.push(threadId); },
  };
  const instance = { instanceId: "codex", driverKind: "codex", adapter } as unknown as ProviderInstance;
  return { instance, sent, interrupted };
}

const refusedQuickTurn: Play = (emit) => {
  emit("turn.started");
  emit("session.started", { sessionId: "native-1", model: "gpt-5.4-mini" });
  emit("runtime.error", { message: CHATGPT_REFUSAL });
  emit("turn.completed", { ok: false, stopReason: CHATGPT_REFUSAL, cost: null });
};
const answered: Play = (emit) => {
  emit("turn.started");
  emit("item.completed", { itemType: "assistant_text", text: "Hi! All good here." });
  emit("turn.completed", { ok: true, cost: null });
};

describe("refusesModel", () => {
  it("knows a refusal that names the model", () => {
    expect(refusesModel(CHATGPT_REFUSAL, "gpt-5.4-mini")).toBe(true);
    expect(refusesModel("There's an issue with the selected model (claude-haiku-4-5). It may not exist or you may not have access to it.", "claude-haiku-4-5")).toBe(true);
    expect(refusesModel("model_not_found: haiku-9 does not exist", "anthropic/haiku-9")).toBe(true);
  });

  it("leaves other failures, and refusals of another model, alone", () => {
    expect(refusesModel("stream disconnected before completion", "gpt-5.4-mini")).toBe(false);
    expect(refusesModel("400 Bad Request: input is too long", "gpt-5.4-mini")).toBe(false);
    expect(refusesModel(CHATGPT_REFUSAL, "gpt-6-luna")).toBe(false);
    expect(refusesModel(undefined, "gpt-5.4-mini")).toBe(false);
  });
});

describe("TurnFallback", () => {
  let scratch: string;
  let file: string;
  let fastModeFile: string;
  let fastModeChanged: ReturnType<typeof vi.fn<() => void>>;
  let stopped: boolean;
  let fallback: TurnFallback;
  let bus: EventBus;
  let delivered: Array<{ event: RuntimeEvent; routed: string | undefined }>;

  beforeEach(() => {
    scratch = mkdtempSync(join(tmpdir(), "tako-quick-fallback-"));
    file = join(scratch, "refused-quick-models.json");
    fastModeFile = join(scratch, "refused-fast-mode.json");
    fastModeChanged = vi.fn<() => void>();
    stopped = false;
    fallback = new TurnFallback({ file, fastModeFile, fastModeChanged, publish: (event) => bus.publish(event), stopped: () => stopped });
    bus = new EventBus(() => {}, (event) => fallback.take(event));
    delivered = [];
    bus.subscribe((event) => delivered.push({ event, routed: fallback.routedModel(event.threadId) }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    bus.detachAll();
    await removeTempDir(scratch);
  });

  const quick = (onFallback = vi.fn()): QuickRoute & { onFallback: ReturnType<typeof vi.fn> } =>
    ({ model: "gpt-5.4-mini", own: { model: "gpt-6-luna", effort: "high", variant: "v" }, onFallback });
  const input: SendTurnInput = { threadId: "t", text: "hey, how are you?", model: "gpt-5.4-mini", system: "You are Elo." };
  const settled = () => vi.waitFor(() => expect(delivered.some(({ event }) => event.type === "turn.completed")).toBe(true));

  it("runs a refused quick turn again on the bot's own model, as one turn with one reply", async () => {
    const { instance, sent } = engine([refusedQuickTurn, answered]);
    bus.attach([instance]);
    const route = quick();

    await expect(fallback.sendTurn(instance, input, route)).resolves.toEqual({ turnId: "turn-1" });
    await settled();

    expect(delivered.map(({ event }) => [event.type, event.turnId])).toEqual([
      ["turn.started", "turn-1"],
      ["session.started", "turn-1"],
      ["item.completed", "turn-1"],
      ["turn.completed", "turn-1"],
    ]);
    expect(delivered.at(-1)).toMatchObject({ event: { ok: true }, routed: undefined });
    expect(delivered.some(({ event }) => event.type === "runtime.error")).toBe(false);
    expect(sent.map(({ model, effort, variant }) => ({ model, effort, variant }))).toEqual([
      { model: "gpt-5.4-mini", effort: undefined, variant: undefined },
      { model: "gpt-6-luna", effort: "high", variant: "v" },
    ]);
    expect(sent[1]).toMatchObject({ threadId: "t", text: input.text, system: input.system });
    expect(route.onFallback).toHaveBeenCalledTimes(1);
  });

  it("remembers the refused quick model for that engine instance, across restarts", async () => {
    const { instance } = engine([refusedQuickTurn, answered]);
    bus.attach([instance]);
    await fallback.sendTurn(instance, input, quick());
    await settled();

    expect([...fallback.refused("codex")]).toEqual(["gpt-5.4-mini"]);
    const restarted = new TurnFallback({ file, fastModeFile, fastModeChanged, publish: () => {}, stopped: () => false });
    expect([...restarted.refused("codex")]).toEqual(["gpt-5.4-mini"]);
    expect([...restarted.refused("claude")]).toEqual([]);

    const catalog: ModelCatalog = { default: "gpt-5.4", options: [{ id: "gpt-5.4", label: "GPT-5.4" }, { id: "gpt-5.4-mini", label: "GPT-5.4 Mini" }] };
    const own = { instanceId: "codex", model: "gpt-5.4" };
    const codex = { models: catalog, adapter: { capabilities: { effortLevels: ["low", "high"] as const } } };
    expect(routeDirectTurn(own, codex, true, 0, fallback.refused("other")).quickModel).toBe("GPT-5.4 Mini");
    expect(routeDirectTurn(own, codex, true, 0, restarted.refused("codex")).quickModel).toBeUndefined();
  });

  it("tries a refused quick model again a day later, also after a restart, and leaves it out for another day when refused again", () => {
    let now = Date.UTC(2026, 11, 26);
    const start = () => new TurnFallback({ file, fastModeFile, fastModeChanged, publish: () => {}, stopped: () => false, now: () => now });
    start().remember("codex", "gpt-5.4-mini");
    const day = 24 * 60 * 60_000;
    now += day - 1;
    const running = start();
    expect([...running.refused("codex")]).toEqual(["gpt-5.4-mini"]);
    now += 1;
    expect([...running.refused("codex")]).toEqual([]);
    running.remember("codex", "gpt-5.4-mini");
    now += day - 1;
    expect([...start().refused("codex")]).toEqual(["gpt-5.4-mini"]);
  });

  it("keeps a quick turn that worked, and says which model it ran on as it settles", async () => {
    const { instance, sent } = engine([answered]);
    bus.attach([instance]);
    await fallback.sendTurn(instance, input, quick());
    await settled();

    expect(sent).toHaveLength(1);
    expect(delivered.at(-1)).toMatchObject({ event: { type: "turn.completed", ok: true }, routed: "gpt-5.4-mini" });
    expect(fallback.routedModel("t")).toBeUndefined();
  });

  it("passes any other failure through and runs nothing again", async () => {
    const { instance, sent } = engine([(emit) => {
      emit("turn.started");
      emit("runtime.error", { message: "stream disconnected before completion" });
      emit("turn.completed", { ok: false, stopReason: "stream disconnected before completion", cost: null });
    }]);
    bus.attach([instance]);
    const route = quick();
    await fallback.sendTurn(instance, input, route);
    await settled();

    expect(delivered.map(({ event }) => event.type)).toEqual(["turn.started", "runtime.error", "turn.completed"]);
    expect(sent).toHaveLength(1);
    expect(route.onFallback).not.toHaveBeenCalled();
    expect([...fallback.refused("codex")]).toEqual([]);
  });

  it("reports the refusal instead of running again once the person pressed Stop", async () => {
    const { instance, sent } = engine([refusedQuickTurn, answered]);
    bus.attach([instance]);
    stopped = true;
    await fallback.sendTurn(instance, input, quick());
    await settled();

    expect(delivered.map(({ event }) => event.type)).toEqual(["turn.started", "session.started", "runtime.error", "turn.completed"]);
    expect(delivered.at(-1)).toMatchObject({ event: { ok: false }, routed: "gpt-5.4-mini" });
    expect(sent).toHaveLength(1);
  });

  it("reports the refusal when the run on the bot's own model cannot start", async () => {
    const { instance, sent } = engine([refusedQuickTurn]);
    const send = instance.adapter.sendTurn;
    instance.adapter.sendTurn = async (turn) => {
      if (sent.length) throw new Error("engine busy");
      return send(turn);
    };
    bus.attach([instance]);
    await fallback.sendTurn(instance, input, quick());
    await settled();

    expect(delivered.map(({ event }) => event.type)).toEqual(["turn.started", "session.started", "runtime.error", "turn.completed"]);
    expect(delivered.at(-1)?.event).toMatchObject({ turnId: "turn-1", ok: false });
  });

  it("leaves a turn that was not moved to a quick model untouched", async () => {
    const { instance, sent } = engine([refusedQuickTurn]);
    bus.attach([instance]);
    await fallback.sendTurn(instance, { ...input, model: "gpt-6-luna" });
    await settled();

    expect(delivered.map(({ event }) => event.type)).toEqual(["turn.started", "session.started", "runtime.error", "turn.completed"]);
    expect(sent).toHaveLength(1);
  });

  describe("a turn in fast mode", () => {
    const fast: SendTurnInput = { ...input, model: "gpt-6.2-sol", effort: "high", fastMode: true, resumeCursor: "native-0", images: [] };
    const failing = (message: string, before: Play = () => {}): Play => (emit) => {
      emit("turn.started");
      before(emit);
      emit("runtime.error", { message });
      emit("turn.completed", { ok: false, stopReason: "failed", cost: null });
    };

    it.each([
      "unexpected status 403 Forbidden: Fast mode is not available on your plan.",
      "Unsupported service_tier: priority",
      "API Error: 400 Something this account cannot do",
    ])("that the AI refuses with %j runs again at normal speed, as one turn without an error", async (refusal) => {
      const { instance, sent } = engine([failing(refusal), answered]);
      bus.attach([instance]);
      await fallback.sendTurn(instance, fast);
      await settled();

      expect(delivered.map(({ event }) => [event.type, event.turnId])).toEqual([
        ["turn.started", "turn-1"], ["item.completed", "turn-1"], ["turn.completed", "turn-1"]]);
      expect(delivered.at(-1)?.event).toMatchObject({ ok: true, fastModeUnavailable: true });
      expect(sent).toEqual([fast, { ...fast, fastMode: false }]);
      expect([...fallback.withoutFastMode("codex")]).toEqual(["gpt-6.2-sol"]);
      expect(fastModeChanged).toHaveBeenCalledTimes(1);
    });

    it("that is refused after some work carries on in the same session instead of doing the work twice", async () => {
      const { instance, sent } = engine([failing("Fast mode is not available", (emit) => {
        emit("session.started", { sessionId: "native-1" });
        emit("item.completed", { itemType: "assistant_text", text: "First half." });
      }), answered]);
      bus.attach([instance]);
      await fallback.sendTurn(instance, fast);
      await settled();

      expect(delivered.filter(({ event }) => event.type === "item.completed")).toHaveLength(2);
      expect(sent[1]).toMatchObject({ text: CONTINUE_AT_NORMAL_SPEED, resumeCursor: "native-1", fastMode: false, model: "gpt-6.2-sol", effort: "high" });
    });

    it("that the engine answered at normal speed by itself leaves fast mode out for an hour, after a restart too", async () => {
      let now = Date.UTC(2026, 11, 27);
      const start = () => new TurnFallback({ file, fastModeFile, fastModeChanged, publish: () => {}, stopped: () => false, now: () => now });
      const { instance, sent } = engine([(emit) => emit("turn.completed", { ok: true, cost: null, fastModeUnavailable: true })]);
      const first = start();
      new EventBus(() => {}, (event) => first.take(event)).attach([instance]);
      await first.sendTurn(instance, fast);
      await vi.waitFor(() => expect(fastModeChanged).toHaveBeenCalledTimes(1));
      expect(sent).toHaveLength(1);
      now += 60 * 60_000 - 1;
      expect([...start().withoutFastMode("codex")]).toEqual(["gpt-6.2-sol"]);
      now += 1;
      expect([...start().withoutFastMode("codex")]).toEqual([]);
    });

    it.each([
      ["a dropped connection", [failing("stream disconnected before completion")], 1],
      ["a request refused at normal speed too", [failing("400 Bad Request: bad image"), failing("400 Bad Request: bad image")], 2],
    ])("that fails for %s shows that failure once and keeps fast mode", async (_, plays, runs) => {
      const { instance, sent } = engine(plays);
      bus.attach([instance]);
      await fallback.sendTurn(instance, fast);
      await settled();

      expect(delivered.map(({ event }) => event.type)).toEqual(["turn.started", "runtime.error", "turn.completed"]);
      expect(sent).toHaveLength(runs);
      expect([...fallback.withoutFastMode("codex")]).toEqual([]);
    });
  });
});
