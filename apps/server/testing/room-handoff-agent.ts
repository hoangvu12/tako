import { splitLaunchNote } from "./launch-note.ts";
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync, existsSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { waitForExit } from "./cleanup.ts";
import { AGENTS_ENV_HEADER } from "../routes/own-mcp-http-path.ts";
import { agentsEnv, connectMcp, type McpMount } from "./mounted-mcp.ts";

type AgentsIntegration = McpMount;
export type AskPermission = (ask: { tool_name: string; input: Record<string, unknown> }) => Promise<{ behavior: string; message?: string }>;

/** A `script` entry runs on the turn whose own text holds every `match` string, once or, with `repeat`, every time. */
type ScriptEntry = { key: string; match: string[]; repeat?: boolean; [field: string]: unknown };

// Claude reads its MCP config and system prompt once at launch; the harness deletes both after the first turn.
const launchFiles = new Map<string, string>();
const readAtLaunch = (path: string) => {
  if (!launchFiles.has(path)) launchFiles.set(path, readFileSync(path, "utf8"));
  return launchFiles.get(path)!;
};

const REPLAYED_HISTORY_END = "[Now reply to the user's latest message:]";
const RECALLED_PASSAGES = /Recalled for this message[\s\S]*?\[end of recalled passages[^\]]*\]/g;
const OPENED_FROM = /\[Thread you opened yourself from [^\n]*/g;
const PERSONS_WORDS_PASSED_ON = /\[From your person \(person\)[^\n]*\n\n(?:>[^\n]*\n+)*/g;

export function ownTurnText(prompt: unknown): string {
  const content = (prompt as any)?.message?.content;
  const text = typeof content === "string" ? content
    : Array.isArray(content) ? content.map((block: any) => typeof block === "string" ? block : block?.text ?? "").join("\n") : "";
  const replayed = text.lastIndexOf(REPLAYED_HISTORY_END);
  return (replayed < 0 ? text : text.slice(replayed + REPLAYED_HISTORY_END.length))
    .replace(RECALLED_PASSAGES, "")
    .replace(PERSONS_WORDS_PASSED_ON, "")
    .replace(OPENED_FROM, "");
}

const HALF_WRITTEN_MS = 20_000;

function readRewritten(path: string): Promise<any> {
  return new Promise((resolve, reject) => {
    let halfWritten: unknown;
    const watcher = watch(path, { signal: AbortSignal.timeout(HALF_WRITTEN_MS) });
    const read = () => {
      try {
        resolve(JSON.parse(readFileSync(path, "utf8")));
      } catch (error) {
        halfWritten = error;
        if (error instanceof SyntaxError) return;
      }
      watcher.close();
    };
    watcher.on("change", read).on("close", () => reject(halfWritten));
    read();
  });
}

async function readPointed(integration: AgentsIntegration, text: string): Promise<string[]> {
  const ids = [...text.matchAll(/ job ([\w-]+)\. Read it with assignment_status/g)].map((match) => match[1]!);
  if (!ids.length) return [];
  const mcp = connectMcp(integration);
  try {
    await mcp.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "room-fixture", version: "1" } });
    const reads: string[] = [];
    for (const id of ids) {
      const reply = await mcp.request("tools/call", { name: "assignment_status", arguments: { id } }) as any;
      reads.push((reply.result?.content ?? []).map((part: any) => part?.text ?? "").join("\n"));
    }
    return reads;
  } finally {
    await mcp.close();
  }
}

/** `{{name}}` in a step's string arguments, and in a scripted entry's reply, becomes what an earlier step's `capture` found. */
function withCaptured(value: unknown, captured: Record<string, string>): unknown {
  if (typeof value === "string") return value.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => captured[name] ?? whole);
  if (Array.isArray(value)) return value.map((item) => withCaptured(item, captured));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withCaptured(item, captured)]));
  return value;
}

async function harnessPost(agent: Record<string, string>, path: string, body: unknown): Promise<any> {
  const response = await fetch(`${agent.TAKO_HARNESS_URL}${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${agent.TAKO_COMMS_TOKEN}` }, body: JSON.stringify(body) });
  return { result: { isError: !response.ok, content: [{ type: "text", text: JSON.stringify(await response.json()) }] } };
}

async function serverToolCall(server: AgentsIntegration, name: string, args: unknown): Promise<any> {
  const connection = connectMcp(server);
  try {
    await connection.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "claude-code", version: "fixture" } });
    return await connection.request("tools/call", { name, arguments: args });
  } finally {
    await connection.close();
  }
}

/** Plan fields: `captureFromPrompt` { name: regex } fills `{{name}}` from what the turn was sent; `launch` replaces Claude's argv files; `progress`/`progressAfterGate` stream around the
 * gate; `approve` asks through Claude's permission-prompt tool (`replyIfDenied` otherwise);
 * `echoSteered` reads what was sent into the turn while it ran and ends the scripted reply with it (after a turn that did not fail, Claude runs a message nobody read as its next turn); `streamTools` reports each scripted step to `toolCall`, so the engine
 * stream shows the calls a real turn would (the host's claim check reads them). */
export interface ScriptedToolCall { id: string; tool: string; args: unknown; ok?: boolean; text?: string }
export async function runRoomHandoffAgent(argv: string[], planPath: string, prompt?: unknown,
  launch?: { integration: AgentsIntegration; system: string; evidence?: Record<string, unknown> },
  progress?: (text: string) => void, steered: () => readonly string[] = () => [],
  toolCall?: (phase: "start" | "end", call: ScriptedToolCall) => void, askPermission?: AskPermission): Promise<string> {
  const arg = (flag: string) => argv[argv.indexOf(flag) + 1];
  const mounted = launch ? [] : Object.values(JSON.parse(readAtLaunch(arg("--mcp-config"))).mcpServers as Record<string, AgentsIntegration>);
  // With a tool selection every server sits behind the gate, which names its upstream in TAKO_GATE_UPSTREAM.
  const agentEnv = (server: AgentsIntegration): Record<string, string> => {
    if (server.url) return server.headers?.[AGENTS_ENV_HEADER] ? agentsEnv(server) : {};
    if (server.env?.TAKO_COMMS_TOKEN || server.env?.TAKO_BOT_ID) return server.env;
    try { return (JSON.parse(server.env?.TAKO_GATE_UPSTREAM ?? "") as AgentsIntegration).env ?? {}; } catch { return {}; }
  };
  const integration = launch?.integration ?? mounted.find(s => agentEnv(s).TAKO_COMMS_TOKEN) ?? mounted.find(s => agentEnv(s).TAKO_BOT_ID);
  if (!integration) {
    // `${planPath}.gates.json` [{ promptIncludes, gateFile }] holds a delegated reply until its gate exists.
    const gatesPath = `${planPath}.gates.json`;
    const taskText = String((prompt as any)?.message?.content ?? "");
    for (const rule of existsSync(gatesPath) ? await readRewritten(gatesPath) as Array<{ promptIncludes: string; gateFile: string; approve?: Parameters<AskPermission>[0]; replies: Record<string, string> }> : []) {
      if (rule.approve && askPermission && taskText.includes(rule.promptIncludes)) return rule.replies[(await askPermission(rule.approve)).behavior]!;
      if (!taskText.includes(rule.promptIncludes) || existsSync(rule.gateFile)) continue;
      await new Promise<void>(resolve => {
        const timer = setInterval(() => {
          if (!existsSync(rule.gateFile)) return;
          clearInterval(timer);
          resolve();
        }, 10);
      });
    }
    return `Handled without teammate tools: ${taskText}`;
  }
  const agent = agentEnv(integration);
  const botId = agent.TAKO_BOT_ID;
  const launchNote = splitLaunchNote(prompt);
  prompt = launchNote.prompt;
  const launchSystem = launch?.system ?? readAtLaunch(arg("--append-system-prompt-file"));
  const system = launchNote.note && typeof launchSystem === "string" ? `${launchSystem}\n\n${launchNote.note}` : launchSystem;
  // Claude snapshots the launch-time system prompt; later instructions arrive in the user message.
  const turnContext = `${system}\n${JSON.stringify(prompt)}`;
  const resumed = turnContext.includes(". Read it with assignment_status");
  // `byPrompt` [{ promptIncludes, plan }] picks a plan by what the turn was sent; first match wins.
  const botPlan = (await readRewritten(planPath))[botId] ?? {};
  const basePlan = (botPlan.byPrompt as Array<{ promptIncludes: string; plan: any }> | undefined)
    ?.find(rule => turnContext.includes(rule.promptIncludes))?.plan ?? botPlan;
  const previous = existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").split("\n").slice(0, -1).filter(Boolean).map(line => JSON.parse(line)) : [];
  const turnIndex = previous.filter(p => p.botId === botId).length;
  // `script`: an unscripted turn fails loudly, and one-shot entries win over `repeat` ones.
  const script = botPlan.script as ScriptEntry[] | undefined;
  const reads = await readPointed(integration, ownTurnText(prompt));
  const own = script ? [ownTurnText(prompt), ...reads].join("\n") : "";
  const used = new Set(previous.filter(p => p.botId === botId && p.planKey).map(p => p.planKey as string));
  const matches = (entry: ScriptEntry) => entry.match.every(text => own.includes(text));
  const entry = script && (script.find(e => !e.repeat && !used.has(e.key) && matches(e)) ?? script.find(e => e.repeat && matches(e)));
  if (script && !entry) {
    appendFileSync(`${planPath}.evidence.jsonl`, JSON.stringify({ botId, turnIndex, threadId: agent.TAKO_THREAD_ID, unplanned: true, resumed, system, prompt, reads }) + "\n");
    throw new Error(`Unplanned fixture turn for ${botId}: ${own.slice(0, 300)}`);
  }
  const plan: any = entry ?? (basePlan.turns ? basePlan.turns[turnIndex] : basePlan);
  if (!plan) throw new Error(`Unexpected extra fixture turn ${turnIndex} for ${botId}`);
  for (const expected of plan.expectSystemIncludes ?? []) if (!system.includes(expected)) throw new Error(`Missing discussion context: ${expected}`);
  for (const expected of plan.expectContextIncludes ?? []) if (![turnContext, ...reads].some((text) => text.includes(expected))) throw new Error(`Missing conversation context: ${expected}`);
  const indexed = Boolean(entry || basePlan.turns);
  const steps = indexed ? plan.steps ?? [] : resumed ? plan.resumeSteps ?? [] : plan.steps ?? [];
  const http = integration.url ? connectMcp(integration) : null;
  const child = http ? null : spawn(integration.command!, integration.args ?? [], { env: { ...process.env, ...integration.env }, stdio: ["pipe", "pipe", "pipe"] });
  const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  let serial = 0;
  let closing = false;
  let isCutOff = false;
  let failure: Error | undefined;
  let rejectRun!: (error: Error) => void;
  const failed = new Promise<never>((_resolve, reject) => { rejectRun = reject; });
  const fail = (error: Error) => {
    if (closing || failure) return;
    failure = error;
    for (const p of pending.values()) p.reject(error);
    pending.clear();
    rejectRun(error);
  };
  const lines = child && createInterface({ input: child.stdout });
  lines?.on("line", line => {
    try {
      const data = JSON.parse(line);
      const waiter = pending.get(data.id);
      if (waiter) { pending.delete(data.id); waiter.resolve(data); }
    } catch { fail(new Error("Fixture MCP returned malformed JSON")); }
  });
  child?.on("error", fail);
  child?.on("exit", (code, signal) => {
    isCutOff ||= !closing;
    fail(new Error(`Fixture MCP exited unexpectedly: ${signal ?? code}`));
  });
  child?.stdin.on("error", fail);
  child?.stderr.resume();
  const call = (method: string, params: unknown = {}) => http ? http.request(method, params) : new Promise<any>((resolve, reject) => {
    if (failure) { reject(failure); return; }
    const id = ++serial; pending.set(id, { resolve, reject });
    child!.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
  const timer = setTimeout(() => fail(new Error("Fixture MCP run timed out")), typeof plan.timeoutMs === "number" ? plan.timeoutMs : 20_000);
  let delayTimer: ReturnType<typeof setTimeout> | undefined;
  let gateTimer: ReturnType<typeof setInterval> | undefined;
  const evidence: unknown[] = [];
  let approval: { behavior: string; message?: string } | undefined;
  try {
    return await Promise.race([failed, (async () => {
      await call("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "room-fixture", version: "1" } });
      evidence.push(await call("tools/list"));
      evidence.push(await call("tools/call", { name: "list_bots", arguments: {} }));
      // `server` names another server the turn mounted ("browser", or a person's own MCP server); `capture` { name: regex }
      // keeps the first group of the result for later steps' `{{name}}`; `delayMs` waits that long before the step; `anyOutcome`
      // records a step that may fail or not without ending the turn.
      const captured: Record<string, string> = {};
      for (const [name, pattern] of Object.entries((plan.captureFromPrompt ?? {}) as Record<string, string>)) captured[name] = new RegExp(pattern).exec(ownTurnText(prompt))?.[1] ?? "";
      for (const step of steps) {
        if (typeof step.delayMs === "number") await new Promise((resolve) => setTimeout(resolve, step.delayMs));
        const server = step.server ? (launch ? undefined : JSON.parse(readAtLaunch(arg("--mcp-config"))).mcpServers?.[step.server] as AgentsIntegration | undefined) : undefined;
        if (step.server && !server) throw new Error(`A scripted ${step.server} step needs that server mounted for the turn`);
        const args = withCaptured(step.arguments, captured);
        const shown = plan.streamTools && toolCall ? { id: `scripted-${process.pid}-${evidence.length}`, tool: String(step.tool ?? "coordinate_bots"), args } : undefined;
        if (shown) toolCall!("start", shown);
        const startedAt = Date.now();
        const response = step.internal ? await harnessPost(agent, step.internal, args) : server ? await serverToolCall(server, step.tool, args) : await call("tools/call", { name: step.tool ?? "coordinate_bots", arguments: args });
        if (shown) toolCall!("end", { ...shown, ok: !(response.error || response.result?.isError), text: (response.result?.content ?? []).map((part: any) => part?.text ?? "").join("\n") });
        evidence.push({ step, response, ms: Date.now() - startedAt });
        if (!step.anyOutcome && Boolean(response.error || response.result?.isError) !== Boolean(step.expectError)) throw new Error(`Unexpected tool outcome: ${JSON.stringify(response)}`);
        for (const [name, pattern] of Object.entries((step.capture ?? {}) as Record<string, string>)) {
          const text = (response.result?.content ?? []).map((part: any) => part?.text ?? "").join("\n");
          const found = new RegExp(pattern).exec(text)?.[1];
          if (!found) throw new Error(`Scripted capture ${name} found nothing in: ${text.slice(0, 300)}`);
          captured[name] = found;
        }
      }
      // A person's answer, like a test gate, is owned by the parent test's timeout.
      if (plan.gateFile || plan.approve) clearTimeout(timer);
      if (plan.approve) {
        if (!askPermission || arg("--permission-prompt-tool") !== "stdio") throw new Error("A scripted approval needs Claude's permission-prompt tool");
        approval = await askPermission(plan.approve);
      }
      if (typeof plan.progress === "string") progress?.(plan.progress);
      // `writeFiles` { name: content }: files the turn writes in its working folder.
      for (const [name, content] of Object.entries((plan.writeFiles ?? {}) as Record<string, string>)) writeFileSync(join(process.cwd(), name), content);
      if (plan.readyFile) writeFileSync(plan.readyFile, "ready");
      if (plan.gateFile && !existsSync(plan.gateFile)) await new Promise<void>(resolve => {
        gateTimer = setInterval(() => {
          if (!existsSync(plan.gateFile)) return;
          clearInterval(gateTimer);
          resolve();
        }, 10);
      });
      if (typeof plan.progressAfterGate === "string") progress?.(plan.progressAfterGate);
      if (plan.delayMs) await new Promise(resolve => { delayTimer = setTimeout(resolve, plan.delayMs); });
      if (plan.fail && !resumed) throw new Error("Scripted addressed agent failure");
      // `failWith`: the turn fails with this engine error, e.g. a signed-out reason.
      if (typeof plan.failWith === "string") throw new Error(plan.failWith);
      if (plan.failResumed && resumed) throw new Error("Scripted failure of a resumed turn");
      if (approval && approval.behavior !== "allow") return plan.replyIfDenied ?? `${plan.reply} (approval ${approval.behavior})`;
      const read = plan.echoSteered ? steered() : [];
      const echoed = read.length ? ` + steered: ${read.join(" | ")}` : "";
      if (entry) return `${String(withCaptured(plan.reply ?? `Result from ${botId}`, captured))}${echoed}`;
      return basePlan.turns ? plan.reply : resumed ? plan.resumeReply ?? `Summary from ${botId}` : plan.reply ?? `Result from ${botId}`;
    })()]);
  } finally {
    closing = true;
    clearTimeout(timer); clearTimeout(delayTimer); clearInterval(gateTimer); lines?.close(); child?.stdin.destroy();
    await (child ? waitForExit(child, { signal: "SIGTERM", graceMs: 500 }) : http!.close());
    if (!isCutOff) appendFileSync(`${planPath}.evidence.jsonl`, JSON.stringify({ botId, turnIndex, threadId: agent.TAKO_THREAD_ID, pid: process.pid,
      model: argv.includes("--model") ? arg("--model") : undefined,
      permissionMode: argv.includes("--permission-mode") ? arg("--permission-mode") : undefined,
      restricted: argv.includes("--restricted"), permissionPromptTool: argv.includes("--permission-prompt-tool"),
      snapshotMode: argv.includes("--system-prompt-snapshot") ? arg("--system-prompt-snapshot") : undefined,
      resumed, system, prompt, evidence, reads, ...(entry ? { planKey: entry.key } : {}), ...(approval ? { approval } : {}), ...launch?.evidence }) + "\n");
  }
}
