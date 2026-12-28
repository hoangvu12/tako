import type { ActionKind } from "../../../packages/shared/action-kinds.ts";
import { TAKO_ACTION_CARD } from "../../../packages/shared/ask-first.ts";
import { isRecord } from "../../../packages/shared/json.ts";
import { toolKind } from "../../../packages/shared/kinds-of.ts";
import type { RuntimeEvent } from "../../../packages/shared/runtime-events.ts";
import type { BrowserStep } from "../browser/step-kind.ts";
import type { ComputerStep } from "../computers/step-kind.ts";
import { unwrappedCommand } from "../drivers/codex-commands.ts";
import { readOnlyPaths } from "../own-file-reads.ts";
import { providerMcpTool } from "../provider-tool-allow.ts";
import { COMPUTER_PURCHASE_REFUSAL, PURCHASE_REFUSAL } from "../purchase-gate.ts";
import { redactSecretsInText } from "../redact.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { Step } from "./decide.ts";
import type { StepAsk } from "./step-gate.ts";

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
    ...(command && !requiresExplicitApproval ? { sameAs: { command: command.command, folder: command.cwd } } : {}),
    ...(server ? { app: server } : {}),
  };
}

const NO_NAME = "(no readable name)";

interface Press {
  sorted: { kind: ActionKind; button?: string; typed: Record<string, string>; shown: Args };
  where: string;
  tool: string;
  args: Args;
  unnamed: string;
  purchaseRefusal: string;
}

const pressAsk = ({ sorted: { kind, button, typed, shown }, where, tool, args, unnamed, purchaseRefusal }: Press, language: string | undefined): StepAsk => ({
  step: { kind, tool, input: { ...shown, ...(Object.keys(typed).length ? { typedBefore: typed } : {}) }, identity: args, click: { page: where, button: button ?? NO_NAME } },
  card: { tool: TAKO_ACTION_CARD, subject: button ? serverLine(language, "server.approval.press", { button }) : unnamed, change: where || argumentsInWords(shown) },
  ...(kind === "buy" ? { insteadOfCard: purchaseRefusal } : {}),
});

export const browserStep = (sorted: BrowserStep, tool: string, args: Args, language: string | undefined): StepAsk =>
  pressAsk({ sorted, where: sorted.page, tool, args, unnamed: serverLine(language, "server.approval.stepOnPage"), purchaseRefusal: PURCHASE_REFUSAL }, language);

export const computerStep = (sorted: ComputerStep, args: Args, language: string | undefined): StepAsk =>
  pressAsk({ sorted, where: sorted.window, tool: String(args.command), args, unnamed: serverLine(language, "server.approval.stepOnScreen"), purchaseRefusal: COMPUTER_PURCHASE_REFUSAL }, language);

export const ASKED_WHEN_OTHERS_WORDS_LEAD: ReadonlySet<ActionKind> = new Set<ActionKind>(["own-work", "make-bot", "delete-data"]);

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

export function ownersNamedIn(args: Args, ownerOf: (kind: "bot" | "automation", id: string) => string | undefined): string | undefined {
  const inPlan = Array.isArray(args.operations) ? args.operations.map((one) => (isRecord(one) ? one.botId : undefined)) : [];
  const bots = [args.for_bot_id, args.targetBotId, ...[args.bots].flat(), ...inPlan].map((id) => ["bot", id] as const);
  const owners = [...bots, ["automation", args.trigger_id] as const].flatMap(([kind, id]) => (typeof id === "string" ? ownerOf(kind, id) ?? [] : []));
  return owners.length ? [...new Set(owners)].join(", ") : undefined;
}

export function ownToolStep(tool: string, args: Args, language: string | undefined, shown: object, belongsToBot?: string): StepAsk {
  const known = toolKind(`mcp__agents__${tool}`, args), kind = known === "by what it calls" ? "added-tool" : known;
  return {
    step: { kind, tool, input: shown, identity: args, ...(belongsToBot ? { belongsToBot } : {}) },
    card: { tool: TAKO_ACTION_CARD, subject: serverLine(language, SUBJECTS[kind] ?? "server.approval.startWork"), change: argumentsInWords(shown) },
  };
}
