import { z } from "zod";

import type { WireCommand } from "../../../../packages/shared/bot-work.ts";
import { isCancelledToolOutput } from "../../../../packages/shared/tool-cancel.ts";
import { safeOutput } from "../../command-text.ts";
import { recallTerms } from "../../message-db.ts";
import { readArguments, shortText } from "./arguments.ts";
import { COMMANDS, type LookUp, type LookUpReaders, type Report } from "./contract.ts";
import { commandOf, isCommand, isObject, isRecent, parsed, recentThreads, stepsOf, type Fields, type Step } from "./steps.ts";
import { clipEnd, clipStart, countWords, fitReport, oneLine, timeSpan } from "./text.ts";

const RUNS_READ = 60;
const COMMAND_CHARS = 160;
const PRINTED_CHARS = 360;
const PRINTED_LINES = 8;
const REPORTED_BEFORE_STEP_MS = 1_000;
const LONGEST_APPROVAL_MS = 10 * 60_000;

const given = z.object({ words: shortText.optional() }).strict();

interface Printed {
  text: string;
  exitCode?: number;
}

interface Run {
  command: string;
  at: number;
  ending: string;
  printed: string;
}

const PREVIEW_CUT = "[… preview shortened]";
const FAILED_WITH = /^Exit code ([1-9]\d*)(?:\n|$)/;

const asText = (value: unknown): string => typeof value === "string" ? value : value === undefined || value === null ? "" : JSON.stringify(value);

const innerBlock = (part: unknown): unknown => isObject(part) && part.type === "content" ? part.content : part;

const isTextBlocks = (value: unknown): value is Fields[] =>
  Array.isArray(value) && value.length > 0 && value.every((part) => isObject(part) && typeof part.type === "string") && value.map(innerBlock).some((part) => isObject(part) && part.type === "text" && "text" in part);

const blocksText = (blocks: readonly Fields[]): string => blocks.map(innerBlock).map((block) => isObject(block) ? asText(block.text) : "").join("\n");

const RESULT_FIELDS: ReadonlySet<string> = new Set(["output", "exitCode", "exit_code"]);

const isOnlyResult = (value: Fields): boolean => Object.keys(value).length > 0 && Object.keys(value).every((name) => RESULT_FIELDS.has(name));

function readPlain(raw: string, hasFailed: boolean): Printed {
  const code = hasFailed ? FAILED_WITH.exec(raw)?.[1] : undefined;
  return code === undefined ? { text: raw } : { text: raw.replace(FAILED_WITH, ""), exitCode: Number(code) };
}

function readPrinted(raw: string, hasFailed: boolean): Printed {
  const value = parsed(raw);
  if (isTextBlocks(value)) return readPlain(blocksText(value), hasFailed);
  if (!isObject(value)) return readPlain(raw, hasFailed);
  if (isTextBlocks(value.content)) return readPlain(blocksText(value.content), hasFailed);
  const exitCode = [value.exitCode, value.exit_code].find((code) => typeof code === "number");
  const ending = exitCode === undefined ? {} : { exitCode };
  if ("stdout" in value && "stderr" in value) return { text: [value.stdout, value.stderr].map(asText).filter(Boolean).join("\n"), ...ending };
  if (isOnlyResult(value) || ("output" in value && isObject(value.metadata))) return { text: asText(value.output), ...ending };
  return readPlain(raw, hasFailed);
}

function printedBy({ thread, tool }: Step, botId: string, readers: LookUpReaders): Printed {
  const hasFailed = tool.ok === false, preview = readPrinted(tool.output ?? "", hasFailed);
  const saved = tool.savedOutput && readers.savedOutput({ botId, threadId: thread.threadId }, tool.savedOutput.file);
  if (saved && !saved.isError) return { ...preview, ...readPrinted(saved.text, hasFailed) };
  if (!tool.output?.endsWith(PREVIEW_CUT)) return preview;
  return { ...preview, text: "(Long output, its end was not kept.)" };
}

function runsReported(steps: readonly Step[], reported: readonly WireCommand[]): Map<Step, WireCommand> {
  const pairs = new Map<Step, WireCommand>();
  for (const command of [...reported].sort((a, b) => b.startedAt - a.startedAt)) {
    const step = steps.find((one) => !pairs.has(one) && commandOf(one) === oneLine(command.command)
      && one.at <= command.startedAt + REPORTED_BEFORE_STEP_MS && command.startedAt - one.at < LONGEST_APPROVAL_MS);
    if (step) pairs.set(step, command);
  }
  return pairs;
}

function ends(text: string): string {
  const lines = safeOutput({ text, startCut: false }).text.split("\n").filter((line) => line.trim());
  return clipStart(lines.slice(-PRINTED_LINES).join("\n"), PRINTED_CHARS);
}

function endingOf(state: WireCommand["state"] | "unknown", exitCode: number | undefined): string {
  if (state === "running") return "still running";
  if (state === "stopped") return "was stopped";
  if (exitCode !== undefined && !(state === "failed" && exitCode === 0)) return `${exitCode === 0 ? "ended well" : "failed"}, exit code ${exitCode}`;
  return state === "done" ? "ended well" : state === "failed" ? "failed" : "how it ended is not known";
}

function stateOf({ thread, tool }: Step, exitCode: number | undefined): WireCommand["state"] | "unknown" {
  if (isCancelledToolOutput(tool.ok, tool.output)) return "stopped";
  if (tool.ok === undefined) return thread.busy ? "running" : "unknown";
  return tool.ok && !exitCode ? "done" : "failed";
}

async function readRun(step: Step, reported: WireCommand | undefined, botId: string, readers: LookUpReaders): Promise<Run> {
  const command = commandOf(step), { threadId } = step.thread;
  const { text, exitCode } = printedBy(step, botId, readers);
  const live = reported && await readers.commandOutput(threadId, reported.id);
  return { command, at: step.at, ending: endingOf(live?.state ?? stateOf(step, exitCode), exitCode), printed: ends(live?.text || text) };
}

async function readReported(threadId: string, { id, command, startedAt, state }: WireCommand, readers: LookUpReaders): Promise<Run> {
  const live = await readers.commandOutput(threadId, id);
  return { command: oneLine(command), at: startedAt, ending: endingOf(live?.state ?? state, undefined), printed: ends(live?.text ?? "") };
}

export const lookAtCommands: LookUp<Report> = {
  ...COMMANDS,
  async answer(args, call, readers) {
    const read = readArguments(given, args);
    if ("refused" in read) return read;
    const threads = recentThreads(call, readers);
    const steps = threads.flatMap((thread) => stepsOf(thread, readers)).filter(({ thread, tool, at }) => isCommand(tool) && (isRecent(at, readers) || (thread.busy && tool.ok === undefined))).sort((a, b) => b.at - a.at).slice(0, RUNS_READ);
    const pairs = new Map(threads.flatMap((thread) => [...runsReported(steps.filter((step) => step.thread === thread), thread.commands ?? [])]));
    const paired = new Set(pairs.values());
    const seen = await Promise.all(steps.map((step) => readRun(step, pairs.get(step), call.botId, readers)));
    const unseen = await Promise.all(threads.flatMap(({ threadId, commands = [] }) =>
      commands.filter((reported) => !paired.has(reported) && (reported.state === "running" || isRecent(reported.startedAt, readers))).map((reported) => readReported(threadId, reported, readers))));
    const terms = recallTerms(read.given.words ?? "");
    const runs = [...seen, ...unseen].map((run) => ({ ...run, matched: countWords(`${run.command}\n${run.printed}`, terms) }))
      .filter(({ matched }) => matched >= Math.ceil(terms.length / 2)).sort((a, b) => b.matched - a.matched || b.at - a.at);
    if (!runs.length) return { report: terms.length ? "No recent command or test run has those words." : "No command or test ran in the last seven days." };
    const now = readers.now();
    return {
      report: fitReport(runs.map(({ command, at, ending, printed }) =>
        `${clipEnd(command, COMMAND_CHARS)}\n  started ${timeSpan(now - at)} ago, ${ending}${printed ? `. It printed last:\n${printed}` : ", printed nothing"}`)),
    };
  },
};
