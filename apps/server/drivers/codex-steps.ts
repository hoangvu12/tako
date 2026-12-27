import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { delimiter, join, resolve } from "node:path";

import { DATA_DIR } from "../config.ts";
import { newId } from "../contracts.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { parseVersionTriple, versionAtLeast } from "./acp/version-probe.ts";
import type { CodexAsk } from "./codex-questions.ts";
import { shellRequest } from "./permission-command.ts";

export const DENY_TIMEOUT_NOTE =
  "Tako: nobody answered this permission request in time. Skip this action and finish what you can without it.";
export const CODEX_STEPS_UNASKED =
  "This Codex can't promise to ask before its own commands and file changes. One may run inside Codex's sandbox without a question. To be asked every time, update Codex or turn its hooks back on.";

const STEP_REFUSED = "This step was not allowed, so it did not run. Do not try it another way.";
const NO_TURN = "The turn this step belongs to has ended, so it did not run.";
const LONGEST_WAIT_SECONDS = 60 * 60;
const WINDOWS_HOOK = "tako-codex-step";

type StepAnswer = { allow: true } | { allow: false; reason: string };
type HookPayload = {
  /** A helper's step carries the parent's id: https://learn.chatgpt.com/docs/hooks */
  session_id: string;
  tool_name: string; tool_use_id: string; cwd?: string; tool_input: { command: string };
};
type AskStep = (step: HookPayload, hookGone: AbortSignal) => Promise<StepAnswer>;
type Request = (method: string, params: unknown) => Promise<any>;
type StepEvent =
  | ({ type: "request.opened"; requestId: string; requestType: "permission"; tool: string; summary: string; input: unknown } & ReturnType<typeof shellRequest>)
  | { type: "request.resolved"; requestId: string; behavior: "allow" | "deny" | "answer"; source: "user" | "timeout" | "system" };

const runningThreads = new Map<string, AskStep>();

function listen(): Promise<number> {
  const server = createServer({ allowHalfOpen: true }, (hook) => {
    const gone = new AbortController();
    let sent = "";
    hook.setEncoding("utf8");
    hook.on("error", () => hook.destroy());
    hook.on("close", () => gone.abort());
    hook.on("end", () => hook.destroy());
    hook.on("data", async (chunk) => {
      sent += chunk;
      if (!sent.endsWith("\n")) return;
      try {
        const step = JSON.parse(sent) as HookPayload;
        const answer = await (runningThreads.get(step.session_id)?.(step, gone.signal) ?? { allow: false, reason: NO_TURN });
        hook.write(JSON.stringify(answer));
        hook.end();
      } catch {
        hook.destroy();
      }
    });
  });
  server.unref();
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
  });
}

const quoted = (part: string) => `'${part.replace(/'/g, "'\\''")}'`;

/** Codex runs a hook in the session's shell. On Windows that is PowerShell or cmd, which share no way to quote a
 * program's path, so the hook there is a batch file found by its bare name (codex-cli 0.180.0, `build_hooks_config`):
 * https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/session/mod.rs */
function hookCommand(port: number): { command: string; folder?: string } {
  const script = SPAWNED_PROXIES.codexStepHook;
  if (process.platform !== "win32") {
    return { command: `env ELECTRON_RUN_AS_NODE=1 ${quoted(process.execPath)} ${quoted(script)} ${port}` };
  }
  const folder = join(DATA_DIR, "codex-steps");
  const line = [process.execPath, script].map((part) => `"${part.replaceAll("%", "%%")}"`).join(" ");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${WINDOWS_HOOK}.cmd`), `@chcp 65001 >nul\r\n@set ELECTRON_RUN_AS_NODE=1\r\n@${line} %1\r\n`);
  return { command: `${WINDOWS_HOOK} ${port}`, folder };
}

let started: Promise<ReturnType<typeof hookCommand>> | undefined;
const startedOnce = () => started ??= listen().then(hookCommand).catch((error: unknown) => {
  started = undefined;
  throw error;
});

/** codex-cli below 0.173 has no `onFailure`: a step runs when its hook is killed or out of time.
 * https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/protocol/src/hooks.rs */
export function codexBlocksWhenHookFails(versionOrUserAgent: unknown): boolean {
  const installed = parseVersionTriple(String(versionOrUserAgent));
  return installed !== null && versionAtLeast(installed, [0, 173, 0]);
}

export interface CodexStepHook {
  args: string[];
  addToPath(path: string | undefined): string | undefined;
  /** Codex skips an untrusted hook. A nested `hooks` table here would replace the one passed with -c, so the key is
   * dotted (codex-cli 0.180.0): https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/config/src/overrides.rs */
  trustConfig(request: Request, cwd: string): Promise<Record<string, unknown>>;
  asksEveryTime(request: Request, codexThreadId: string, userAgent: unknown): Promise<boolean>;
}

export async function codexStepHook(): Promise<CodexStepHook> {
  const { command, folder } = await startedOnce();
  const listed = async (request: Request, where: { cwds: string[] } | { threadId: string }) => {
    const reply = await request("hooks/list", where).catch(() => null);
    return reply?.data?.flatMap((entry: any) => entry.hooks).find((hook: any) => hook.command === command);
  };
  return {
    // Undocumented `onFailure`: without it a hook that crashes or runs out of time lets the step run (codex-cli 0.180.0):
    // https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/hooks/src/events/common.rs
    args: ["-c", `hooks.PreToolUse=[{matcher="^(Bash|apply_patch)$",hooks=[{type="command",command=${JSON.stringify(command)},timeout=${LONGEST_WAIT_SECONDS},onFailure="block"}]}]`],
    addToPath: (path) => folder ? [folder, path].filter(Boolean).join(delimiter) : path,
    trustConfig: async (request, cwd) => {
      const hook = await listed(request, { cwds: [cwd] });
      return hook ? { "hooks.state": { [hook.key]: { trusted_hash: hook.currentHash } } } : {};
    },
    asksEveryTime: async (request, codexThreadId, userAgent) => {
      const hook = await listed(request, { threadId: codexThreadId });
      return codexBlocksWhenHookFails(userAgent) && hook?.enabled === true && hook.trustStatus === "trusted";
    },
  };
}

/** Codex takes a file line with spaces around it too (codex-cli 0.180.0):
 * https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/apply-patch/src/streaming_parser.rs */
const changedFiles = (patch: string) => [...patch.matchAll(/^\s*\*\*\* (?:(?:Add|Update|Delete) File|Move to): ([^\n]+)/gm)].map(([, file]) => file!.trim());

/** https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/core/src/tools/runtimes/unified_exec/launch.rs#L87 */
const SANDBOX_REFUSAL = "Command denied by sandbox";

export class AllowedSteps {
  readonly #steps = new Map<string, string>();
  readonly #refusedBySandbox = new Set<string>();

  has(id: string): boolean { return this.#steps.has(id); }
  allow(step: HookPayload): void { this.#steps.set(step.tool_use_id, sameStep(step)); }
  ended(item: { id: string; aggregatedOutput?: unknown }): void {
    const step = this.#steps.get(item.id);
    if (step && String(item.aggregatedOutput).startsWith(SANDBOX_REFUSAL)) this.#refusedBySandbox.add(step);
  }
  takeRetryAfterSandboxRefusal(step: HookPayload): boolean { return this.#refusedBySandbox.delete(sameStep(step)); }
}

const sameStep = ({ tool_name, tool_input, cwd }: HookPayload): string => JSON.stringify([tool_name, tool_input.command, cwd]);

export function answerStepsDuringTurn(codexThreadId: string, turn: {
  asks: Map<string, CodexAsk>; allowed: AllowedSteps; waitMs: number; emit(event: StepEvent): void;
}): () => void {
  const ask: AskStep = (step, hookGone) => new Promise((answer) => {
    if (turn.allowed.takeRetryAfterSandboxRefusal(step)) {
      turn.allowed.allow(step);
      return answer({ allow: true });
    }
    const requestId = newId();
    const finish = (behavior: "allow" | "deny" | "answer", message?: string, source: "user" | "timeout" | "system" = "user") => {
      if (!turn.asks.delete(requestId)) return;
      clearTimeout(timer);
      if (behavior === "allow") turn.allowed.allow(step);
      answer(behavior === "allow" ? { allow: true } : { allow: false, reason: message?.trim() || STEP_REFUSED });
      turn.emit({ type: "request.resolved", requestId, behavior, source });
    };
    const timer = setTimeout(() => finish("deny", DENY_TIMEOUT_NOTE, "timeout"), turn.waitMs);
    timer.unref();
    hookGone.addEventListener("abort", () => finish("deny", undefined, "system"));
    turn.asks.set(requestId, finish);
    const { command } = step.tool_input, patch = step.tool_name === "apply_patch", files = patch ? changedFiles(command) : [];
    turn.emit({
      type: "request.opened", requestId, requestType: "permission",
      tool: patch ? "edit" : "shell",
      summary: patch ? files.join(", ") || "edit" : command,
      input: patch && step.cwd ? { ...step.tool_input, changes: files.map((file) => ({ path: resolve(step.cwd!, file) })) } : step.tool_input,
      ...shellRequest(patch ? undefined : command, step.cwd),
    });
  });
  runningThreads.set(codexThreadId, ask);
  return () => { if (runningThreads.get(codexThreadId) === ask) runningThreads.delete(codexThreadId); };
}
