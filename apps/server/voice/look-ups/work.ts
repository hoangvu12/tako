import { liveCardKind } from "../../../../packages/shared/live-approval.ts";
import { pullRequestAddress } from "../../../../packages/shared/pull-request.ts";
import type { WireTask } from "../../../../packages/shared/wire.ts";
import { describeTool } from "../../activity.ts";
import { isClosed, STATUS_LABEL } from "../../tracked-tasks.ts";
import { noArguments, readArguments } from "./arguments.ts";
import { WORK, type CallInProgress, type LookUp, type LookUpReaders, type Report } from "./contract.ts";
import { commandOf, isCommand, pathOf, stepsOf, type Step } from "./steps.ts";
import { clipEnd, fitReport, oneLine, spokenText, timeSpan } from "./text.ts";

const LATELY_MS = 7 * 86_400_000;
const PULL_REQUEST_WAIT_MS = 1_500;
const PULL_REQUESTS_ASKED = 4;
const TITLE_CHARS = 80;
const DETAIL_CHARS = 160;

const ago = (at: number, now: number): string => `${timeSpan(now - at)} ago`;

function stepWords({ tool }: Step): string {
  if (isCommand(tool)) return `ran ${clipEnd(commandOf({ tool }), DETAIL_CHARS)}`;
  const { app, label } = describeTool(tool.name, tool.input);
  return clipEnd(oneLine([app && `${app}:`, label, tool.step?.target].filter(Boolean).join(" ")), DETAIL_CHARS);
}

function stateWords(thread: WireTask, now: number): string {
  if (thread.subagent) return thread.subagent.status === "done" ? "finished" : thread.subagent.status === "failed" ? "failed" : "working";
  if (thread.activity === "waiting-on-you") return "waiting for the user";
  if (thread.activity === "no-signal") return "started, but gives no sign of progress";
  if (thread.activity === "dead") return "stopped unexpectedly";
  if (thread.activity === "parked.computer") return "waiting for its computer";
  if (thread.busy) return `working${thread.turnStartedAt ? ` for ${timeSpan(now - thread.turnStartedAt)}` : ""}`;
  return "not working right now";
}

function chatBlock(thread: WireTask, readers: LookUpReaders): string {
  const now = readers.now(), path = pathOf(thread, readers);
  const step = stepsOf(thread, readers).at(-1);
  const question = path.findLast(({ card }) => liveCardKind(card) !== null)?.card;
  const answer = path.findLast(({ role, kind, text }) => role === "bot" && kind === "text" && text?.trim());
  const isWorking = thread.busy || thread.subagent?.status === "running";
  return [
    `This chat: ${stateWords(thread, now)}.`,
    ...(question ? [`  Open question: ${clipEnd(spokenText([question.title, question.subtitle].filter(Boolean).join(": ")), DETAIL_CHARS)}`] : []),
    ...(step ? [`  Last step, ${ago(step.at, now)}: ${stepWords(step)}${step.tool.ok === false ? " (failed)" : ""}`] : []),
    ...(!isWorking && answer ? [`  Last answer, ${ago(answer.at, now)}: ${clipEnd(spokenText(answer.text!), DETAIL_CHARS)}`] : []),
    ...(thread.commands ?? []).filter(({ state }) => state === "running").map(({ label, startedAt }) => `  Still running for ${timeSpan(now - startedAt)}: ${clipEnd(oneLine(label), DETAIL_CHARS)}`),
    ...path.flatMap(({ toBot }) => (toBot && (toBot.state === "waiting" || toBot.state === "working") ? [`  Asked ${oneLine(toBot.to.name)}: ${clipEnd(oneLine(toBot.text), TITLE_CHARS)} (${toBot.state === "waiting" ? "not read yet" : "at work"})`] : [])),
  ].join("\n");
}

async function pullRequestState(url: string, readers: LookUpReaders): Promise<string> {
  const { hostname, pathname } = new URL(url);
  const [, owner, repo, , number] = pathname.split("/");
  const address = hostname === "github.com" && pullRequestAddress(owner ?? null, repo ?? null, number ?? null);
  if (!address) return "state not known";
  let timer: NodeJS.Timeout | undefined;
  const tooLate = new Promise<"unreached">((resolve) => { timer = setTimeout(() => resolve("unreached"), PULL_REQUEST_WAIT_MS); });
  const look = await Promise.race([readers.pullRequest(address), tooLate]).finally(() => clearTimeout(timer));
  return look === "unreached" || !look.pull ? "state not known" : look.pull.state;
}

async function taskLines(call: CallInProgress, readers: LookUpReaders): Promise<string[]> {
  const now = readers.now();
  const tasks = readers.visibleTasks(call).filter(({ status, updatedAt }) => !isClosed(status) || now - updatedAt < LATELY_MS)
    .sort((a, b) => Number(isClosed(a.status)) - Number(isClosed(b.status)) || b.updatedAt - a.updatedAt);
  const links = tasks.flatMap(({ key, links: all }) => all.filter(({ kind }) => kind === "pr").map(({ url }) => ({ key, url }))).slice(0, PULL_REQUESTS_ASKED);
  const pulls = await Promise.all(links.map(async ({ key, url }) => ({ key, state: await pullRequestState(url, readers) })));
  return tasks.map(({ key, title, status, updatedAt }) => {
    const states = pulls.filter((pull) => pull.key === key).map(({ state }) => `, pull request ${state}`).join("");
    return `Task "${clipEnd(oneLine(title), TITLE_CHARS)}": ${STATUS_LABEL[status]}, changed ${ago(updatedAt, now)}${states}`;
  });
}

export const lookAtWork: LookUp<Report> = {
  ...WORK,
  async answer(args, call, readers) {
    const read = readArguments(noArguments, args);
    if ("refused" in read) return read;
    const here = readers.visibleThreads(call).find(({ threadId }) => threadId === call.threadId);
    return { report: fitReport([...(here ? [chatBlock(here, readers)] : []), call.soFar, ...await taskLines(call, readers)]) };
  },
};
