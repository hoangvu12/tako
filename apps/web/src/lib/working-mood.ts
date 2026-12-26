import { TYPING_PHASE } from "./friendly-activity";
import { STEP_PHASE_MARK } from "./live-step-words";

export const WORKING_MOODS = ["thinking", "writing", "replying", "searching", "browsing", "running", "reading", "waiting", "error", "done"] as const;
export type WorkingMood = (typeof WORKING_MOODS)[number];

const BY_POOL: Record<string, WorkingMood> = {
  thinking: "thinking",
  generic: "thinking",
  memory: "thinking",
  web: "searching",
  page: "browsing",
  openPage: "browsing",
  browsing: "browsing",
  clicking: "browsing",
  screen: "browsing",
  computer: "browsing",
  form: "writing",
  typingInto: "writing",
  editing: "writing",
  saving: "writing",
  code: "writing",
  publish: "writing",
  commands: "running",
  files: "reading",
  team: "waiting",
};

export function workingMood({ phase, waiting = false, failed = false, done = false }: {
  phase?: string | null;
  waiting?: boolean;
  failed?: boolean;
  done?: boolean;
}): WorkingMood {
  if (done) return "done";
  if (failed || phase?.startsWith("notice:")) return "error";
  if (waiting) return "waiting";
  if (!phase) return "thinking";
  if (phase === TYPING_PHASE) return "replying";
  if (phase.startsWith("friendly:service:")) return "browsing";
  return BY_POOL[phase.startsWith("friendly:") ? phase.slice("friendly:".length).split(STEP_PHASE_MARK, 1)[0]! : ""] ?? "thinking";
}

const WORD_GROUP: Record<WorkingMood, string> = {
  thinking: "thinking",
  searching: "looking",
  browsing: "looking",
  reading: "looking",
  running: "working",
  writing: "working",
  replying: "writing",
  waiting: "waiting",
  error: "error",
  done: "done",
};

export function wordGroup(phase: string): string {
  return phase.startsWith("friendly:") && !phase.includes(STEP_PHASE_MARK) ? WORD_GROUP[workingMood({ phase })] : phase;
}
