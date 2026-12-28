import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { AnyProviderDriver, DriverCreateInput, ProviderInstance, RemoteMcpSpec, RuntimeEvent, TextGenerationUsage } from "../../contracts.ts";
import { CALL_THREAD_PREFIX } from "../../drivers/hidden-turn-text.ts";
import { failedReplyReason } from "../../failed-reply-reason.ts";
import { harnessPort } from "../../harness-port.ts";
import { OWN_MCP_HTTP_PATH, SESSION_MCP_SERVER } from "../../routes/own-mcp-http-path.ts";
import { serveSessionMcp } from "../../session-mcp.ts";
import { answerOf, CALL_SERVER, callToolsMcp, lineOf, NotHeard, TALKED_OVER, type PickedModel } from "./call-tools.ts";
import { ReplyFailed, type OpenThinker, type Thinker, type ThinkerEvent, type ThinkerLine } from "./contract.ts";
import { thinksOnCalls } from "./on-calls.ts";
import { warmUp } from "./warm-up.ts";

export interface EngineThinkerModel extends PickedModel {
  driver: AnyProviderDriver;
  input: DriverCreateInput<any>;
  used: (usage: TextGenerationUsage) => void;
}

interface Turn {
  on(event: ThinkerEvent): void;
  signal: AbortSignal;
  started: boolean;
  spoke: boolean;
  gap: string;
  failure?: ReplyFailed;
  end(error?: unknown): void;
}

const NOT_ON_A_CALL = "This is a voice call: only the call's own functions run here.";

export function engineThinker(engine: EngineThinkerModel): Thinker {
  return {
    async open(input, signal) {
      signal.throwIfAborted();
      if (!thinksOnCalls(engine.driver.driverKind)) throw new Error(`${engine.driver.metadata.displayName} can't think on a call yet: Tako can't keep it to the call's own functions.`);
      const line = hiddenSession(await engine.driver.create(engine.input), engine, input);
      try {
        await warmUp(line, signal);
        return line;
      } catch (error) {
        await line.close();
        throw error;
      }
    },
  };
}

function hiddenSession(instance: ProviderInstance, engine: EngineThinkerModel, { instructions, tools }: OpenThinker): ThinkerLine {
  const { adapter } = instance;
  const threadId = `${CALL_THREAD_PREFIX}${randomUUID()}`;
  const cwd = mkdtempSync(join(tmpdir(), "tako-voice-call-"));
  const mcp = serveSessionMcp(callToolsMcp(tools, async (call) => running ? await answerOf(call, running.on, running.signal) : TALKED_OVER));
  const server: RemoteMcpSpec & { alwaysLoad: true } = {
    type: "http",
    url: `http://127.0.0.1:${harnessPort()}${OWN_MCP_HTTP_PATH}${SESSION_MCP_SERVER}`,
    headers: { authorization: `Bearer ${mcp.token}` },
    alwaysLoad: true,
  };
  const isPi = engine.driver.driverKind === "piAgent";
  const everyTurn = {
    threadId, cwd, model: engine.model, system: instructions, approvalMode: "supervised" as const, onCall: true,
    ...(isPi ? { toolScope: { allow: [`mcp:${CALL_SERVER}:*`] } } : {}),
    integrations: { custom: { [CALL_SERVER]: server } },
    ...(engine.effort ? { effort: engine.effort } : {}),
    ...(engine.variant ? { variant: engine.variant } : {}),
    ...(engine.fastMode ? { fastMode: true } : {}),
  };
  const callTools = isPi ? [] : tools.map(({ name }) => `mcp__${CALL_SERVER}__${name}`);
  const asksForCallTool = ({ tool }: Extract<RuntimeEvent, { type: "request.opened" }>) => callTools.includes(tool);
  let running: Turn | null = null;
  let resumeCursor: string | undefined;
  let sending: Promise<unknown> = Promise.resolve();

  const interrupt = (turn: Turn) => {
    adapter.interruptTurn(threadId, undefined, "reply-sent").catch(turn.end);
  };
  const decide = (event: Extract<RuntimeEvent, { type: "request.opened" }>) => {
    const decision = asksForCallTool(event) ? { behavior: "allow" as const } : { behavior: "deny" as const, message: NOT_ON_A_CALL, byTako: true as const };
    const turn = running;
    void adapter.respondToRequest(threadId, event.requestId!, decision).then((outcome) => {
      if (outcome !== "unavailable" || !turn || turn.signal.aborted) return;
      interrupt(turn);
      turn.end(new Error("The AI asked something during the call that could not be answered."));
    });
  };

  const endPrograms = () => instance.dispose();

  adapter.onEvent((event) => {
    if (event.threadId !== threadId) return;
    if (event.type === "session.started" && event.sessionId) resumeCursor = event.sessionId;
    if (event.type === "request.opened") return decide(event);
    if (event.type === "turn.completed") engine.used({ model: engine.model, ...event.usage, ...(event.cost == null ? {} : { costUsd: event.cost }) });
    const turn = running;
    if (!turn) return;
    if (event.type === "turn.started") {
      turn.started = true;
      adapter.cacheKeepWarm?.hold(threadId, Infinity);
      if (turn.signal.aborted) interrupt(turn);
    } else if (event.type === "content.delta" && event.streamKind === "assistant_text") {
      const delta = turn.gap + event.delta;
      turn.gap = "";
      turn.spoke = true;
      turn.on({ type: "text", delta });
    } else if (event.type === "item.completed" && event.itemType === "assistant_text") {
      if (turn.spoke) turn.gap = "\n";
    } else if (event.type === "runtime.error") {
      turn.failure = new ReplyFailed(event.message, failedReplyReason(event.message, event));
    } else if (event.type === "turn.completed") {
      turn.end(event.ok ? undefined : turn.failure ?? new Error(`The reply ended: ${event.stopReason ?? "failed"}`));
    } else turn.on({ type: "working" });
  });

  return lineOf((said, on, signal) => new Promise((resolve, reject) => {
    const stop = () => { if (turn.started) interrupt(turn); };
    const turn: Turn = { on, signal, started: false, spoke: false, gap: "", end(error) {
      if (running === turn) running = null;
      signal.removeEventListener("abort", stop);
      if (error === undefined) resolve();
      else reject(turn.started ? error : new NotHeard(error instanceof Error ? error.message : String(error), { cause: error }));
    } };
    running = turn;
    signal.addEventListener("abort", stop, { once: true });
    sending = adapter.sendTurn({ ...everyTurn, text: said, ...(resumeCursor ? { resumeCursor } : {}) }).catch(turn.end);
  }), async () => {
    mcp.close();
    await endPrograms();
    await sending;
    await endPrograms();
    await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  });
}
