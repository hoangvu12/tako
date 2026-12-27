import type { ActionKind } from "../../../packages/shared/action-kinds.ts";
import { TAKO_ACTION_CARD } from "../../../packages/shared/ask-first.ts";
import { isRecord } from "../../../packages/shared/json.ts";
import { BROWSER_TOOL_KINDS, COMPUTER_COMMAND_KINDS, toolKind } from "../../../packages/shared/kinds-of.ts";
import type { RuntimeEvent } from "../../../packages/shared/runtime-events.ts";
import { stepAction } from "../browser/agent-browser-batch.ts";
import { BATCH_TOOL } from "../browser/tools.ts";
import { computerPurchases } from "../computer-purchase.ts";
import { programTool } from "../computers/device-control/desktop-tools.ts";
import { unwrappedCommand } from "../drivers/codex-commands.ts";
import { readOnlyPaths } from "../own-file-reads.ts";
import { providerMcpTool } from "../provider-tool-allow.ts";
import { purchaseGate } from "../purchase-gate.ts";
import { redactSecretsInText } from "../redact.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { Step } from "./decide.ts";
import type { StepAsk } from "./step-gate.ts";
import { withoutTypedSecrets } from "./typed-passwords.ts";

type Args = Record<string, unknown>;

function inWords(value: unknown): string {
  if (Array.isArray(value)) return value.map(inWords).join("; ");
  return isRecord(value) ? Object.entries(value).map(([name, one]) => `${name}: ${inWords(one)}`).join(", ") : String(value);
}

export const argumentsInWords = (args: object): string =>
  redactSecretsInText(Object.entries(args).map(([name, value]) => `${name}: ${inWords(value)}`).join("\n"));

const SHORTENS = /^(?:(?:head|tail)(?: -n ?\d+| -c ?\d+| -\d+)?|wc(?: -[lwcm]+)?|sort(?: -[nrufbdg]+)?)$/;
const MAY_RUN_MORE = /[\u2018-\u201f&|;<>$`]/u;
const POSIX_CALL = /^(?:\/(?:usr\/)?bin\/)?(?:ba|z|da|k)?sh -l?c /;
const WINDOWS_CALL = /^"?(?:C:\\(?:Windows\\System32\\WindowsPowerShell\\v1\.0|Program Files\\PowerShell\\\d+)\\)?(?:powershell|pwsh)(?:\.exe)?"?(?: -(?:NoProfile|NoLogo|NonInteractive))* -Command /i;

function onlyReads(asked: unknown): boolean {
  if (typeof asked !== "string") return false;
  const command = POSIX_CALL.test(asked) || WINDOWS_CALL.test(asked) ? unwrappedCommand(asked) : asked;
  const [read = "", ...pipedInto] = command.trim().split(/\s+\|\s+/);
  if (MAY_RUN_MORE.test(asked.replaceAll(" | ", " ")) || !pipedInto.every((filter) => SHORTENS.test(filter))) return false;
  return read === "pwd" || [read, `${read} .`].some((one) => readOnlyPaths(one) !== null);
}

type PermissionRequest = Pick<Extract<RuntimeEvent, { type: "request.opened" }>, "tool" | "summary" | "command" | "input" | "requiresExplicitApproval">;

export function engineStep({ tool, summary, command, input, requiresExplicitApproval }: PermissionRequest, appKind?: ActionKind): Step {
  const args = isRecord(input) ? input : {}, named = appKind ?? toolKind(tool, args);
  const kind = named === "command" && !requiresExplicitApproval && onlyReads(command?.command ?? args.command) ? "look" : named, server = providerMcpTool(tool)?.server;
  const said = input !== undefined && JSON.stringify(input).includes(summary.slice(0, 80)) ? {} : { asks: summary };
  return {
    kind: kind === "by what it calls" ? "added-tool" : kind,
    tool,
    input: { ...said, ...(input === undefined ? {} : { arguments: input }), ...(command ? { folder: command.cwd } : {}) },
    ...(server ? { app: server } : {}),
  };
}

const batchCalls = (args: Args): { name: string; args: Args }[] =>
  (Array.isArray(args.steps) ? args.steps : []).map(stepAction).filter(isRecord).map(({ do: action, ...rest }) => ({ name: `agent_browser_${action}`, args: rest }));

const finishesPurchase = (session: string, name: string, args: Args): boolean => name === BATCH_TOOL
  ? batchCalls(args).every((call) => browserKind(call.name, call.args) !== "browser-commit" || purchaseGate.buttonFinishesPurchase(session, call.name, call.args))
  : purchaseGate.buttonFinishesPurchase(session, name, args);

function browserKind(name: string, args: Args): ActionKind {
  if (name === BATCH_TOOL) return batchCalls(args).some((call) => browserKind(call.name, call.args) === "browser-commit") ? "browser-commit" : "browser-move";
  const kind = Object.hasOwn(BROWSER_TOOL_KINDS, name) ? BROWSER_TOOL_KINDS[name]! : "browser-commit";
  return kind === "by what it calls" ? "browser-commit" : kind;
}

export function browserStep(session: string | undefined, { name, args }: { name: string; args: Args }, language: string | undefined): StepAsk | null {
  const kind = browserKind(name, args);
  if (kind !== "browser-commit") return null;
  if (session && finishesPurchase(session, name, args)) return null;
  const shown = withoutTypedSecrets(name, args, (tool, given) => purchaseGate.pressing(session ?? "", tool, given).button);
  const { page, button } = session ? purchaseGate.pressing(session, name, args) : { page: "", button: undefined };
  const buttons = name === BATCH_TOOL && session ? batchCalls(args).flatMap((call) => purchaseGate.pressing(session, call.name, call.args).button ?? []) : [];
  return {
    step: { kind, tool: name, input: { ...shown, ...(page ? { page } : {}), ...(buttons.length ? { buttons } : {}) }, identity: args, ...(button ? { click: { page, button } } : {}) },
    card: {
      tool: TAKO_ACTION_CARD,
      subject: button ? serverLine(language, "server.approval.press", { button }) : serverLine(language, "server.approval.stepOnPage"),
      change: page || argumentsInWords(shown),
    },
  };
}

const commandKind = (command: string): ActionKind =>
  Object.entries(COMPUTER_COMMAND_KINDS).find(([known]) => programTool(known) === programTool(command))?.[1] ?? "computer-commit";

export function computerStep(threadId: string, args: Args, language: string | undefined): StepAsk | null {
  const kind = commandKind(String(args.command));
  if (kind !== "computer-commit" || computerPurchases.finishesConfirmed(threadId, args)) return null;
  const { page, button } = computerPurchases.pressing(threadId, args);
  return {
    step: { kind, tool: String(args.command), input: { ...args, ...(page ? { screen: page } : {}) }, ...(button ? { click: { page, button } } : {}) },
    card: {
      tool: TAKO_ACTION_CARD,
      subject: button ? serverLine(language, "server.approval.press", { button }) : serverLine(language, "server.approval.stepOnScreen"),
      change: page || argumentsInWords(args),
    },
  };
}

const SUBJECTS: Partial<Record<ActionKind, ServerLineKey>> = {
  "remote-command": "server.approval.ownComputer", "start-work": "server.approval.startWork", "own-work": "server.approval.ownWork",
  "make-bot": "server.approval.makeBot", "connection": "server.approval.connection", "use-login": "server.approval.useLogin",
  "spending": "server.approval.spending", "delete-data": "server.approval.deleteData", "access-setting": "server.approval.accessSetting",
  "app-upkeep": "server.approval.accessSetting", "delete-bot": "server.approval.deleteBot",
};

export function withNames(args: Args, nameOf: (id: string) => string | undefined): Args {
  const named = (value: unknown): unknown => Array.isArray(value) ? value.map(named) : typeof value === "string" ? nameOf(value) ?? value : value;
  return Object.fromEntries(Object.entries(args).map(([name, value]) => [name.replace(/_ids?$/, ""), named(value)]));
}

export function ownToolStep(tool: string, args: Args, language: string | undefined, shown: object): StepAsk {
  const known = toolKind(`mcp__agents__${tool}`, args), kind = known === "by what it calls" ? "added-tool" : known;
  return {
    step: { kind, tool, input: shown, identity: args },
    card: { tool: TAKO_ACTION_CARD, subject: serverLine(language, SUBJECTS[kind] ?? "server.approval.startWork"), change: argumentsInWords(shown) },
  };
}
