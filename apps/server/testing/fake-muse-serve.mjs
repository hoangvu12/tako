#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const museAsks = (sourceIndex) => ({
  approvalId: "p1", currentRequirementId: { approvalId: "p1", sourceIndex }, subject: { command: "git push" },
  availableChoices: [{ choiceId: "yes", label: "Yes", decision: "approved", scope: "once" }, { choiceId: "no", label: "No", decision: "denied", scope: "once" }],
});

if (process.argv.includes("--version")) {
  console.log("1.4.9");
  process.exit(0);
}
const log = (entry) => appendFileSync(process.env.FAKE_MUSE_LOG, JSON.stringify(entry) + "\n");
log({ argv: process.argv.slice(2), home: process.env.HOME, pid: process.pid });
const { FAKE_MUSE_TURN, FAKE_MUSE_INTERRUPT, FAKE_MUSE_EXIT_DELAY_MS, FAKE_MUSE_START_FILE } = process.env;
const savedNames = process.env.FAKE_MUSE_SAVED_NAMES;
const resumeNames = process.env.FAKE_MUSE_RESUME_NAMES;
const send = (frame) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...frame }) + "\n");
let asking;
const askToPush = () => send({ method: "approval/requested", params: { ...asking, ...museAsks(0), toolName: "bash" } });
const failsOnSteer = () => process.env.FAKE_MUSE_FAILS_ON_STEER && !existsSync(process.env.FAKE_MUSE_FAILS_ON_STEER);
const toldToEndWell = () => readFileSync(`${process.env.FAKE_MUSE_FAILS_ON_STEER}.now`, "utf8") === "ends";
const whenToldToFail = (fail) => existsSync(`${process.env.FAKE_MUSE_FAILS_ON_STEER}.now`) ? fail() : void setTimeout(whenToldToFail, 10, fail);
const input = createInterface({ input: process.stdin });
if (FAKE_MUSE_EXIT_DELAY_MS) input.on("close", () => setTimeout(() => process.exit(0), Number(FAKE_MUSE_EXIT_DELAY_MS)));
input.on("line", (line) => {
  const { id, method, params = {} } = JSON.parse(line);
  if (id === undefined) return;
  if (method === "initialize") {
    const ready = () => FAKE_MUSE_START_FILE && !existsSync(FAKE_MUSE_START_FILE) ? void setTimeout(ready, 10) : send({ id, result: { schema: { fingerprint: "sha256:fake" }, grantedCapabilities: savedNames ? ["sessionMcp"] : [] } });
    return ready();
  }
  if (method === "model/list") return send({ id, result: { models: [{ modelId: "muse-fake-1.0", isDefault: true }] } });
  if (method === "session/read") {
    log({ method, params });
    return send({ id, ...(process.env.FAKE_MUSE_SESSION_READ ? JSON.parse(process.env.FAKE_MUSE_SESSION_READ)
      : { result: { session: { workspaceRoot: process.cwd() } } }) });
  }
  if (savedNames && ["session/start", "session/resume", "turn/start"].includes(method)) {
    log({ method, params });
    const occupied = JSON.parse(method === "session/resume" && resumeNames ? resumeNames : savedNames);
    if (Object.keys(params.config?.mcpServers ?? {}).some((name) => occupied.includes(name))) {
      return send({ id, error: { code: -32030, message: "session MCP server name conflicts with a host or plugin server",
        data: { kind: "commandRejected", reason: "session_mcp_name_conflict" } } });
    }
  }
  if (method === "session/resume" && process.env.FAKE_MUSE_RESUME_NOT_FOUND) {
    return send({ id, error: { code: -32020, message: "session not found", data: { kind: "sessionNotFound" } } });
  }
  if (method === "session/resume") {
    const workspaceRoot = process.env.FAKE_MUSE_RESUMED_WORKSPACE
      ?? JSON.parse(process.env.FAKE_MUSE_SESSION_READ ?? "{}").result?.session?.workspaceRoot ?? process.cwd();
    return send({ id, result: { commandId: params.commandId, session: { sessionId: params.sessionId, workspaceRoot } } });
  }
  if (method === "session/start") return send({ id, result: { session: { sessionId: "s-1", modelId: "muse-fake-1.0" } } });
  if (method === "turn/interrupt" && FAKE_MUSE_INTERRUPT === "refuse") {
    return send({ id, error: { code: -32000, message: "interrupt refused", data: { kind: "invalidState" } } });
  }
  if (method === "turn/interrupt" && FAKE_MUSE_INTERRUPT === "silent") return;
  if (method === "approval/decide" && process.env.FAKE_MUSE_DECIDE_ERROR) {
    log({ method, params });
    return send({ id, error: { code: -32050, message: "the approval could not be saved", data: { kind: process.env.FAKE_MUSE_DECIDE_ERROR } } });
  }
  send({ id, result: { commandId: params.commandId } });
  if (FAKE_MUSE_TURN === "unreadable-question") {
    if (method === "turn/start") {
      asking = { sessionId: params.sessionId, turnId: params.commandId };
      send({ method: "userInput/requested", params: { ...asking, userInputId: "u1", toolName: "ask_user", questions: [{ id: "q1" }] } });
    }
    if (method === "userInput/cancel" && params.userInputId === "u1") send({ method: "turn/completed", params: { ...asking, terminal: "completed" } });
    return;
  }
  if (FAKE_MUSE_TURN === "approval") {
    log({ method, params });
    if (method === "turn/start") {
      asking = { sessionId: params.sessionId, turnId: params.commandId };
      if (!process.env.FAKE_MUSE_ASKS_ON_STEER) askToPush();
    }
    if (method === "turn/steer" && process.env.FAKE_MUSE_ASKS_ON_STEER) setTimeout(askToPush, 50);
    if (method === "approval/decide" && process.env.FAKE_MUSE_ASKS_TWICE) {
      if (params.requirementId.sourceIndex === 0 && params.choiceId === "yes") {
        send({ method: "approval/updated", params: { ...asking, ...museAsks(0), change: "choices" } });
        send({ method: "approval/updated", params: { ...asking, ...museAsks(1), change: "requirement" } });
      } else {
        send({ method: "approval/resolved", params: { ...asking, approvalId: "p1", decision: params.choiceId === "yes" ? "approved" : "denied" } });
        send({ method: "turn/completed", params: { ...asking, terminal: "completed" } });
      }
    }
    return;
  }
  if (method === "turn/steer" && failsOnSteer()) {
    writeFileSync(process.env.FAKE_MUSE_FAILS_ON_STEER, "failed");
    whenToldToFail(() => {
      const turn = { sessionId: params.sessionId, turnId: params.expectedTurnId };
      if (toldToEndWell()) {
        send({ method: "item/completed", params: { sessionId: params.sessionId, item: { itemId: "m0", kind: "agentMessage", status: "completed", turnId: turn.turnId, text: "First half." } } });
        return send({ method: "turn/completed", params: { ...turn, terminal: "completed" } });
      }
      send({ method: "item/completed", params: { sessionId: params.sessionId, item: { itemId: "u2", kind: "userMessage", status: "completed", turnId: turn.turnId, text: params.input[0].text } } });
      send({ method: "item/completed", params: { sessionId: params.sessionId, item: { itemId: "r2", kind: "reasoning", status: "completed", turnId: turn.turnId, text: "Reading it." } } });
      send({ method: "turn/completed", params: { ...turn, terminal: "failed", error: { message: "The model is overloaded." } } });
    });
    return;
  }
  if (method === "turn/start" && failsOnSteer()) return writeFileSync(`${process.env.FAKE_MUSE_FAILS_ON_STEER}.waits`, "");
  if (method !== "turn/start" || FAKE_MUSE_TURN === "hang") return;
  const { sessionId, commandId: turnId } = params;
  if (FAKE_MUSE_TURN === "subagent") {
    for (const item of [{ itemId: "a1", kind: "subagent", objective: "Review the diff" }, { itemId: "c1", kind: "toolCall", tool: "bash", args: "{}" }]) {
      send({ method: "item/started", params: { sessionId, item: { ...item, status: "inProgress", turnId } } });
      send({ method: "item/completed", params: { sessionId, item: { ...item, status: "completed", turnId } } });
    }
  }
  send({ method: "item/completed", params: { sessionId, item: { itemId: "m1", kind: "agentMessage", status: "completed", turnId, text: "hello" } } });
  send({ method: "turn/completed", params: { sessionId, turnId, terminal: "completed" } });
});
