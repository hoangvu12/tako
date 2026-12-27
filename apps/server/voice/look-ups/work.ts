import { liveCardKind } from "../../../../packages/shared/live-approval.ts";
import { pullRequestAddress } from "../../../../packages/shared/pull-request.ts";
import type { WireTask } from "../../../../packages/shared/wire.ts";
import { describeTool } from "../../activity.ts";
import { isClosed, STATUS_LABEL, type TrackedTask } from "../../tracked-tasks.ts";
import { noArguments, readArguments } from "./arguments.ts";
import { WORK, type CallInProgress, type LookUp, type LookUpReaders, type Report } from "./contract.ts";
import { activeAt, commandOf, isCommand, pathOf, recentThreads, stepsOf, type Step } from "./steps.ts";
import { clipEnd, fitReport, oneLine, spokenText, timeSpan } from "./text.ts";

const JUST_FINISHED_MS = 6 * 3_600_000;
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
  return thread.waitingForTeammates ? "waiting for other bots" : "not working right now";
}

function threadBlock(thread: WireTask, name: string, readers: LookUpReaders): string {
  const now = readers.now(), path = pathOf(thread, readers);
  const step = stepsOf(thread, readers).at(-1);
  const question = path.findLast(({ card }) => liveCardKind(card) !== null)?.card;
  const answer = path.findLast(({ role, kind, text }) => role === "bot" && kind === "text" && text?.trim());
  const isWorking = thread.busy || thread.subagent?.status === "running";
  return [
    `${name}: ${stateWords(thread, now)}.`,
    ...(question ? [`  Open question: ${clipEnd(spokenText([question.title, question.subtitle].filter(Boolean).join(": ")), DETAIL_CHARS)}`] : []),
    ...(step ? [`  Last step, ${ago(step.at, now)}: ${stepWords(step)}${step.tool.ok === false ? " (failed)" : ""}`] : []),
    ...(!isWorking && answer ? [`  Last answer, ${ago(answer.at, now)}: ${clipEnd(spokenText(answer.text!), DETAIL_CHARS)}`] : []),
    ...(thread.commands ?? []).filter(({ state }) => state === "running").map(({ label, startedAt }) => `  Still running for ${timeSpan(now - startedAt)}: ${clipEnd(oneLine(label), DETAIL_CHARS)}`),
    ...(thread.botJobs ?? []).map(({ peer, title, state }) => `  Asked ${oneLine(peer.name)}: ${clipEnd(oneLine(title), TITLE_CHARS)} (${state.replaceAll("-", " ")})`),
  ].join("\n");
}

const isActive = (thread: WireTask): boolean =>
  Boolean(thread.busy || thread.waitingForTeammates || thread.botJobs?.length || thread.subagent?.status === "running" || thread.commands?.some(({ state }) => state === "running"));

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

function taskLine({ title, status, updatedAt }: TrackedTask, pulls: readonly string[], now: number): string {
  return `Task "${clipEnd(oneLine(title), TITLE_CHARS)}": ${STATUS_LABEL[status]}, changed ${ago(updatedAt, now)}${pulls.map((state) => `, pull request ${state}`).join("")}`;
}

async function taskLines(call: CallInProgress, readers: LookUpReaders): Promise<string[]> {
  const now = readers.now();
  const tasks = readers.visibleTasks(call).filter(({ status, updatedAt }) => !isClosed(status) || now - updatedAt < JUST_FINISHED_MS)
    .sort((a, b) => Number(isClosed(a.status)) - Number(isClosed(b.status)));
  const links = tasks.flatMap(({ key, links: all }) => all.filter(({ kind }) => kind === "pr").map(({ url }) => ({ key, url }))).slice(0, PULL_REQUESTS_ASKED);
  const pulls = await Promise.all(links.map(async ({ key, url }) => ({ key, state: await pullRequestState(url, readers) })));
  return tasks.map((task) => taskLine(task, pulls.filter(({ key }) => key === task.key).map(({ state }) => state), now));
}

export const lookAtWork: LookUp<Report> = {
  ...WORK,
  async answer(args, call, readers) {
    const read = readArguments(noArguments, args);
    if ("refused" in read) return read;
    const now = readers.now();
    const here = readers.visibleThreads(call).find(({ threadId }) => threadId === call.threadId);
    const others = recentThreads(call, readers).filter((thread) => thread.threadId !== call.threadId);
    const isHelper = (thread: WireTask) => Boolean(thread.openedBy || thread.parent || thread.background);
    const active = others.filter(isActive);
    const finished = others.filter((thread) => !isActive(thread) && isHelper(thread) && now - activeAt(thread) < JUST_FINISHED_MS);
    const named = (thread: WireTask) => threadBlock(thread, `${isHelper(thread) ? "Helper" : "Chat"} "${clipEnd(oneLine(thread.title), TITLE_CHARS)}"`, readers);
    return {
      report: fitReport([
        ...(here ? [threadBlock(here, "This chat", readers)] : []),
        call.soFar,
        ...active.map(named),
        ...await taskLines(call, readers),
        ...finished.map(named),
      ]),
    };
  },
};
