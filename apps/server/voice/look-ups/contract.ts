import type { WireTask } from "../../../../packages/shared/wire.ts";
import type { createPullRequests } from "../../pull-requests.ts";
import type { RunningCommands } from "../../running-commands.ts";
import type { Message } from "../../store.ts";
import type { savedOutputText } from "../../tool-output.ts";
import type { TrackedTask } from "../../tracked-tasks.ts";
import type { CallWords } from "../call-words.ts";

export const REPORT_CHARS = 2_000;

export interface CallInProgress {
  botId: string;
  threadId: string;
  callId: string;
  soFar: string;
}

export type CalledChat = Pick<CallInProgress, "botId" | "threadId">;

export interface LookUpReaders {
  visibleThreads(call: CalledChat): readonly WireTask[];
  visibleTasks(call: CalledChat): readonly TrackedTask[];
  isAllHere(call: CalledChat): boolean;
  path(threadId: string): readonly Message[];
  callWords: Pick<CallWords, "read">;
  commandOutput: RunningCommands["output"];
  savedOutput: typeof savedOutputText;
  pullRequest: ReturnType<typeof createPullRequests>;
  now(): number;
}

export interface Refusal {
  refused: string;
}

export interface PastLine {
  id: string;
  date: string;
  speaker: string;
  words: string;
  passage?: string;
  previous?: string;
  next?: string;
}

export interface PastLines {
  found: PastLine[];
  hasMore: boolean;
  advice?: string;
}

export interface Report {
  report: string;
}

export interface CallTool {
  name: string;
  description: string;
  parameters: { type: "object"; properties: Readonly<Record<string, object>>; required?: readonly string[] };
}

export interface LookUpAsked {
  name: string;
  args: unknown;
}

export interface LookUp<Answer extends PastLines | Report = PastLines | Report> extends CallTool {
  answer(args: unknown, call: CallInProgress, readers: LookUpReaders): Promise<Answer | Refusal>;
}

export const EARLIER_CALLS = {
  name: "look_in_earlier_calls",
  description: "Search the words spoken on earlier calls with the user. They are not in session_search.",
  parameters: {
    type: "object",
    properties: {
      words: { type: "string", description: "Two to six telling words to find." },
      open: { type: "string", description: "The id of a line you were given, to read more of it. Send the same words." },
      firstDay: { type: "string", description: "Only from this day on: YYYY-MM-DD, today, yesterday, 3d or 2w." },
      lastDay: { type: "string", description: "Only up to and including this day." },
    },
    required: ["words"],
  },
} as const satisfies CallTool;

export const WORK = {
  name: "check_on_work",
  description: "See where the work of this chat stands right now: what runs, its last step, what waits for an answer, the last result of this call, and your tasks with the state of their pull requests. Your other threads are in list_threads.",
  parameters: { type: "object", properties: {} },
} as const satisfies CallTool;

export const COMMANDS = {
  name: "look_at_commands",
  description: "See the commands and test runs of your work, newest first, with how each ended and the last lines it printed.",
  parameters: {
    type: "object",
    properties: { words: { type: "string", description: "Only runs with these words in the command or in what it printed." } },
  },
} as const satisfies CallTool;

export const EDITS = {
  name: "look_at_edits",
  description: "See which files your work changed, with the changed parts, newest first.",
  parameters: {
    type: "object",
    properties: { file: { type: "string", description: "Only files with this name, or with this in their path." } },
  },
} as const satisfies CallTool;
