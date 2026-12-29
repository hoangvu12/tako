import { homedir } from "node:os";
import type { FastModeCost, ModelCatalog } from "../contracts.ts";
import { spawnCli } from "../procs.ts";
import { mergeLocalInject } from "./local-inject.ts";
import { enterClaudeRenewal, killClaudeTree } from "./claude-stored-login.ts";
import { OFFICIAL_CLAUDE_ID } from "./claude-model-extras.ts";
import { CLAUDE_MODEL_PROBE_ARGS } from "./claude-model-probe-args.ts";

interface ClaudeListedModel {
  value?: unknown;
  resolvedModel?: unknown;
  displayName?: unknown;
  supportsFastMode?: unknown;
  fastModeCost?: FastModeCost;
}

interface ClaudeStartAnswer {
  models?: unknown;
  account?: { apiKeySource?: unknown; tokenSource?: unknown };
  fast_mode_state?: unknown;
  fast_mode_disabled_reason?: unknown;
}

/** Asked for fast mode at start, 2.1.354 answers "off" and why for a sign-in without it. */
const NOT_KNOWN_YET = new Set<unknown>(["pending", "network_error"]);

function listedModels({ models, account, fast_mode_state, fast_mode_disabled_reason }: ClaudeStartAnswer): ClaudeListedModel[] | null {
  if (!Array.isArray(models) || !models.length) return null;
  const without = fast_mode_state === "off" && !NOT_KNOWN_YET.has(fast_mode_disabled_reason);
  const byKey = typeof account?.apiKeySource === "string" && account.apiKeySource !== "none";
  const bySubscription = !byKey && account?.tokenSource !== "ANTHROPIC_AUTH_TOKEN";
  return (models as ClaudeListedModel[]).map(({ supportsFastMode, ...model }) =>
    supportsFastMode === true && !without ? { ...model, supportsFastMode, ...(bySubscription ? { fastModeCost: "usage-credits" as const } : {}) } : model);
}

/** Claude Code lists only its current models: 2.1.354 leaves these out and still runs them in fast mode.
 * https://code.claude.com/docs/en/fast-mode */
const UNLISTED_WITH_FAST_MODE = new Set(["claude-opus-5-5", "claude-opus-5"]);

const PROBE_TIMEOUT_MS = 25_000;
const PROBE_REQUEST_ID = "tako-model-probe";
const ALIASES = new Set(["default", "opus", "sonnet", "haiku", "fable"]);
const FAMILIES = ["fable", "opus", "sonnet", "haiku"];

/** The models the installed Claude Code lists in its stream-json `initialize` answer (the Agent SDK's
 * `supportedModels()`), or null when it gave none. No user message is written, so no model is called. */
async function probeClaudeModels(cli: string, env: NodeJS.ProcessEnv): Promise<ClaudeListedModel[] | null> {
  const probeEnv = { ...env, CLAUDE_CODE_AUTO_CONNECT_IDE: "0", CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL: "1" };
  const renewal = await enterClaudeRenewal(probeEnv);
  let child: ReturnType<typeof spawnCli>;
  try {
    child = spawnCli(cli, [...CLAUDE_MODEL_PROBE_ARGS], { cwd: homedir(), env: probeEnv, stdio: ["pipe", "pipe", "pipe"] });
    renewal.track(child);
  } catch {
    renewal.release();
    return null;
  }
  return new Promise((resolve) => {
    let settled = false;
    let buffer = "";
    const finish = (models: ClaudeListedModel[] | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void killClaudeTree(child, probeEnv);
      resolve(models);
    };
    const timer = setTimeout(() => finish(null), PROBE_TIMEOUT_MS);
    timer.unref?.();
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        let frame: { type?: unknown; response?: { request_id?: unknown; subtype?: unknown; response?: ClaudeStartAnswer } };
        try { frame = JSON.parse(line); } catch { continue; }
        if (frame?.type !== "control_response" || frame.response?.request_id !== PROBE_REQUEST_ID) continue;
        finish(frame.response.subtype === "success" ? listedModels(frame.response.response ?? {}) : null);
        return;
      }
    });
    child.stderr.resume();
    child.on("error", () => finish(null));
    child.on("close", () => finish(null));
    child.stdin.on("error", () => {});
    child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: PROBE_REQUEST_ID, request: { subtype: "initialize" } })}\n`);
  });
}

const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;
const isAlias = (id: string) => ALIASES.has(id.replace(/\[1m\]$/i, ""));
const concreteId = (entry: ClaudeListedModel) => {
  const named = text(entry.resolvedModel) ?? text(entry.value);
  return named && !isAlias(named) ? named : undefined;
};
const snapshotBase = (id: string) => /^(.+)-\d{8}$/.exec(id)?.[1];
const family = (id: string) => id.split("-").find((token) => FAMILIES.includes(token));
const claudeLabel = (label: string) => /^claude\b/i.test(label) ? label : `Claude ${label}`;

function strongestOf(named: RegExp, options: ModelCatalog["options"]): string | undefined {
  return options.filter((option) => !option.custom && !option.orgBlocked && named.test(option.id)).map((option) => option.id)
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
}

export const strongestOpus = (options: ModelCatalog["options"]) => strongestOf(/^claude-opus-\d+(?:-\d{1,2})?$/, options);

export const standInForLimited = ({ default: usual, options }: ModelCatalog, limited: string): string =>
  (limited.startsWith("claude-opus-") ? strongestOf(/^claude-sonnet-\d+(?:-\d{1,2})?$/, options) : undefined) ?? usual;

function insertBeforeFamily(options: ModelCatalog["options"], row: ModelCatalog["options"][number]): void {
  const firstOfFamily = family(row.id) ? options.findIndex((option) => family(option.id) === family(row.id)) : -1;
  options.splice(firstOfFamily === -1 ? options.length : firstOfFamily, 0, row);
}

function withListedClaudeModels(catalog: ModelCatalog, listed: readonly ClaudeListedModel[]): ModelCatalog {
  const labelsByConcreteId = new Map<string, string>();
  for (const entry of listed) {
    const value = text(entry.value), label = text(entry.displayName), resolved = text(entry.resolvedModel);
    if (value && label && (!resolved || resolved === value) && !labelsByConcreteId.has(value)) labelsByConcreteId.set(value, label);
  }
  const withFastMode = listed.find((entry) => entry.supportsFastMode === true);
  const fastModeById = new Map<string, boolean>();
  const options = [...catalog.options];
  const has = (id: string) => options.some((option) => option.id === id);
  for (const entry of listed) {
    const named = concreteId(entry);
    if (!named) continue;
    const base = snapshotBase(named);
    const id = base && has(base) ? base : named;
    fastModeById.set(id, entry.supportsFastMode === true);
    if (has(id)) continue;
    const label = labelsByConcreteId.get(id) ?? labelsByConcreteId.get(named);
    insertBeforeFamily(options, { id, label: label ? claudeLabel(label) : id });
  }
  return { default: strongestOpus(options) ?? catalog.default, options: options.map((option) => fastModeById.get(option.id) ?? (withFastMode && UNLISTED_WITH_FAST_MODE.has(option.id))
    ? { ...option, fastMode: true as const, ...(withFastMode?.fastModeCost ? { fastModeCost: withFastMode.fastModeCost } : {}) } : option) };
}

const listedClaudeModelsOf = (catalog: ModelCatalog): ClaudeListedModel[] => catalog.options
  .filter((option) => OFFICIAL_CLAUDE_ID.test(option.id))
  .map((option) => ({ value: option.id, resolvedModel: option.id, displayName: option.label, supportsFastMode: option.fastMode, fastModeCost: option.fastModeCost }));

export function claudeModelList(cli: string, env: NodeJS.ProcessEnv, configured: () => ModelCatalog) {
  let lastListed: ClaudeListedModel[] | null = null;
  const read = async (): Promise<ModelCatalog | null> => {
    const catalog = configured();
    const resolved = await mergeLocalInject(lastListed ? withListedClaudeModels(catalog, lastListed) : catalog, env).catch(() => null);
    return resolved?.options.length ? resolved : null;
  };
  return {
    read,
    remember(catalog: ModelCatalog): void { lastListed ??= listedClaudeModelsOf(catalog); },
    async probe(): Promise<{ catalog: ModelCatalog | null; listed: boolean }> {
      const answer = await probeClaudeModels(cli, env);
      const listed = answer?.some((entry) => concreteId(entry)) ? answer : null;
      if (listed) lastListed = listed;
      return { catalog: await read(), listed: listed !== null };
    },
  };
}
