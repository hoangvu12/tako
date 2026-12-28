import type { TextGenerationOptions, TextGenerationUsage } from "../../contracts.ts";
import { stripLeakedSystemHarnessMessages } from "../../../../packages/shared/system-message-guard.ts";
import { authenticateWithRetry, type AuthenticateRetryPolicy } from "./authenticate-retry.ts";
import { acpRpcError } from "./rpc-error.ts";
import { AcpTextProcess, type AcpTextCall, type AcpTextLaunch } from "./text-process.ts";
import { availableCommandNames } from "./turn-state.ts";

const BACKGROUND_TEXT_TIMEOUT_MS = 120_000;
export const BACKGROUND_TEXT_MAX_CHARS = 200_000;
const SLOW_START_MS = 15_000;

export interface AcpOneShotInput extends AcpTextLaunch {
  process?: AcpTextProcess;
  prompt: string | null;
  defaultModel: string;
  pickAuthMethod: (methods: Array<{ id?: string }>) => string | null;
  auth: AuthenticateRetryPolicy;
  clientCapabilitiesMeta?: Record<string, unknown>;
  sanitizePromptText?: (text: string, availableCommands: readonly string[], cwd?: string) => string;
  configure?: (ctx: { request: (method: string, params: unknown) => Promise<any>; sessionId: string; session: any }) => Promise<string | null | undefined>;
  options?: TextGenerationOptions;
}

function neutralizeLeadingSlashCommand(text: string): string {
  return text.replace(/^(\s*)\/([A-Za-z0-9][A-Za-z0-9_:-]*)(?=$|\s)/u, "$1/ $2");
}

export function runAcpOneShot(input: AcpOneShotInput): Promise<string> {
  const { signal, onUsage } = input.options ?? {};
  const name = input.displayName;
  if (signal?.aborted) return Promise.reject(new Error(`${name} background call aborted`));
  return new Promise<string>((resolve, reject) => {
    const process = input.process ?? new AcpTextProcess(input);
    let settled = false;
    let asked = false;
    let output = "";
    let availableCommands: string[] = [];
    let model: string | undefined;
    let usage: TextGenerationUsage | undefined;

    const finish = async (error?: Error, givenUp = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      const stillStarting = givenUp && !asked && Date.now() - process.startedAt < SLOW_START_MS;
      const answeredWithError = asked && error?.cause !== undefined;
      // Windows keeps the session folder locked until the process exits.
      await process.leave(call, !error || stillStarting || answeredWithError);
      if (!error && usage) {
        try {
          onUsage?.(usage);
        } catch {
          error = new Error(`${name} usage callback failed`);
        }
      }
      const cleaned = stripLeakedSystemHarnessMessages(output);
      if (error) reject(error);
      else if (!cleaned && input.prompt !== null) reject(new Error(`${name} background call returned no text`));
      else resolve(cleaned);
    };
    const abort = () => finish(new Error(`${name} background call aborted`), true);
    const timer = setTimeout(() => finish(new Error(`${name} background call timed out`), true), input.options?.timeoutMs ?? BACKGROUND_TEXT_TIMEOUT_MS);
    timer.unref?.();
    const requireOpen = () => {
      if (settled) throw new Error(`${name} background call closed`);
    };
    const request = async (method: string, params: unknown): Promise<any> => {
      requireOpen();
      return process.request(method, params);
    };

    const call: AcpTextCall = {
      sessionId: null,
      fail: (error) => void finish(error),
      asked: (method) => void finish(new Error(`${name} background call asked for ${method}, which it may not use`)),
      update: (update) => {
        const commands = availableCommandNames(update);
        if (commands) {
          availableCommands = commands;
          return;
        }
        if (!asked) return;
        const kind = update?.sessionUpdate;
        if (kind === "tool_call" || kind === "tool_call_update") {
          void finish(new Error(`${name} background call tried to use a tool`));
          return;
        }
        if (kind === "agent_message_chunk") {
          const text = update?.content?.text;
          if (typeof text !== "string") return;
          output += text;
          if (output.length > BACKGROUND_TEXT_MAX_CHARS) void finish(new Error(`${name} background answer exceeded its limit`));
        }
      },
    };
    process.join(call);
    if (input.prompt === null && process.opened) return void finish();
    signal?.addEventListener("abort", abort, { once: true });

    (async () => {
      const init = await process.initialize(async () => {
        const started = await process.request("initialize", {
          protocolVersion: 1,
          clientInfo: { name: "tako_memory", version: "1" },
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
            ...(input.clientCapabilitiesMeta ? { _meta: input.clientCapabilitiesMeta } : {}),
          },
        });
        const methods: Array<{ id?: string }> = Array.isArray(started?.authMethods) ? started.authMethods : [];
        const methodId = input.pickAuthMethod(methods);
        if (methodId) {
          await authenticateWithRetry(input.auth, () => process.request("authenticate", { methodId })
            .catch((error: Error) => { throw acpRpcError(error.cause ?? error, "authenticate"); }), requireOpen);
        } else if (input.auth.authFailure === "fail") {
          throw new Error(input.auth.loginNote);
        }
        return started;
      });
      requireOpen();
      const session = await process.openSession(input.cwd);
      if (typeof session?.sessionId !== "string") throw new Error(`${name} background session/new returned no sessionId`);
      if (settled) {
        process.closeSession(session.sessionId);
        return;
      }
      const sessionId: string = session.sessionId;
      call.sessionId = sessionId;
      model = typeof session?.models?.currentModelId === "string" ? session.models.currentModelId
        : typeof init?._meta?.modelState?.currentModelId === "string" ? init._meta.modelState.currentModelId : undefined;
      model = await input.configure?.({ request, sessionId, session }) ?? model;
      if (input.prompt === null) return void finish();
      const promptText = input.sanitizePromptText
        ? input.sanitizePromptText(input.prompt, availableCommands, input.cwd)
        : neutralizeLeadingSlashCommand(input.prompt);
      asked = true;
      const result = await request("session/prompt", { sessionId, prompt: [{ type: "text", text: promptText }] });
      const reported = result?.usage ?? result?._meta ?? {};
      const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined);
      const inputTokens = count(reported.inputTokens), outputTokens = count(reported.outputTokens);
      if (inputTokens !== undefined || outputTokens !== undefined) {
        // opencode 1.18.25 reports cache reads beside inputTokens; other agents count them inside.
        const cached = count(reported.cachedReadTokens) || undefined;
        const total = count(reported.totalTokens);
        const beside = cached !== undefined && (total === undefined || total >= (inputTokens ?? 0) + (outputTokens ?? 0) + cached);
        usage = {
          model: model ?? input.defaultModel,
          input: beside ? (inputTokens ?? 0) + cached : inputTokens,
          output: outputTokens,
          ...(cached !== undefined ? { cachedInput: beside ? cached : Math.min(cached, inputTokens ?? 0) } : {}),
        };
      }
      if (result?.stopReason !== "end_turn") throw new Error(`${name} background call stopped: ${String(result?.stopReason ?? "unknown")}`);
      void finish();
    })().catch((error: unknown) => void finish(error instanceof Error ? error : new Error(String(error))));
  });
}
