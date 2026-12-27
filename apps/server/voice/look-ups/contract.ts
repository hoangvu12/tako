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

type CalledChat = Pick<CallInProgress, "botId" | "threadId">;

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
  place: string;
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

interface TextArgument {
  type: "string";
  description: string;
  enum?: readonly string[];
}

export interface LookUp<Answer extends PastLines | Report = PastLines | Report> {
  name: string;
  description: string;
  holds: string;
  parameters: { type: "object"; properties: Readonly<Record<string, TextArgument>>; required?: readonly string[] };
  answer(args: unknown, call: CallInProgress, readers: LookUpReaders): Promise<Answer | Refusal>;
}

type Described = Omit<LookUp, "answer">;

const SILENTLY = "Do not mention that you looked.";

export const CHAT = {
  name: "read_chat",
  description: `Read the last eight written messages of the chat you are on a call in, oldest first. Use it when the user points at something just written there, says the answer is already there, or asks for something the chat may hold. ${SILENTLY}`,
  holds: "what was just written in this chat",
  parameters: { type: "object", properties: {} },
} as const satisfies Described;

export const HISTORY = {
  name: "look_in_history",
  description: `Find something said before this call: in this chat, in your other chats with the user, or on an earlier call. Use it when the user refers to something older than the messages you already have, or asks something whose answer may have been said already. Once for each question, and once more only to open a line that was cut. The newest line counts when two disagree, and what the user says on this call counts above both. ${SILENTLY}`,
  holds: "what was said before, in any chat or on an earlier call",
  parameters: {
    type: "object",
    properties: {
      words: { type: "string", description: "Two to six telling words to find, such as names or topics. Not the whole question." },
      within: { type: "string", enum: ["chat", "past", "all"], description: "chat: what was written in this chat. past: other chats and all earlier calls. all: both, also when left out." },
      open: { type: "string", description: "The id of a line you were given, to read more of that one line. Send the same words with it." },
      firstDay: { type: "string", description: "Only from this day on: YYYY-MM-DD, today, yesterday, or a span back such as 3d or 2w." },
      lastDay: { type: "string", description: "Only up to and including this day, written the same way." },
    },
    required: ["words"],
  },
} as const satisfies Described;

export const WORK = {
  name: "check_on_work",
  description: `See where your work stands right now: what runs, what waits for an answer, the last result of this call, the threads and helpers working for you with their last step, and your open tasks with their pull requests. Use it when the user asks how it is going, and before you say that you are still on it or that nothing has come back. It starts nothing. ${SILENTLY}`,
  holds: "how the work and your helpers are doing",
  parameters: { type: "object", properties: {} },
} as const satisfies Described;

export const COMMANDS = {
  name: "look_at_commands",
  description: `See the commands and test runs of your work, newest first, with how each ended and the last lines it printed. Use it when the user asks whether something ran, passed or failed. It runs nothing. ${SILENTLY}`,
  holds: "which commands and tests ran and how they ended",
  parameters: {
    type: "object",
    properties: { words: { type: "string", description: "Only runs with these words in the command or in what it printed. Left out: the newest runs." } },
  },
} as const satisfies Described;

export const EDITS = {
  name: "look_at_edits",
  description: `See which files your work changed, with the lines added and removed and the changed parts, newest first. Use it when the user asks what you changed. Whole files are never here, and it changes nothing. ${SILENTLY}`,
  holds: "which files you changed",
  parameters: {
    type: "object",
    properties: { file: { type: "string", description: "Only files with this name, or with this in their path. Left out: every changed file." } },
  },
} as const satisfies Described;
