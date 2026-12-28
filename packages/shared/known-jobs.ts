/** Words of a saved job: plain text, or the name of something that changes from one time to the next. */
export type JobWords = ReadonlyArray<string | { blank: string }>;

export interface KnownJobRow {
  id: string;
  title: string;
  /** The program's window, or the website's host. */
  where: string;
  on: "website" | "program";
  /** Computers it went through on. A website's job works from any computer. */
  computers: string[];
  isReadyForRoutines: boolean;
  learnedAt: number;
  usedAt?: number;
}

export interface KnownJobStep {
  do: "open" | "press" | "type" | "choose" | "key" | "scroll" | "wait" | "read";
  name?: JobWords;
  /** button, link, textbox and so on. */
  kind?: string;
  /** Set for a thing without a name: what stands beside it, empty when nothing does. */
  nameless?: JobWords;
  near?: JobWords;
  /** What is typed, chosen, pressed on the keyboard or waited for. */
  text?: JobWords;
  /** The value is read from the screen each time: the words it stands after. */
  readAfter?: JobWords;
  address?: JobWords;
}

export interface KnownJobWay {
  /** "website", or the system as Node names it: win32, darwin, linux. */
  system: string;
  steps: KnownJobStep[];
  workedOn: Array<{ computerId: string; computer: string; times: number; lastAt: number; isReadyForRoutines: boolean }>;
}

export interface KnownJob extends KnownJobRow {
  changes: string[];
  firstTookMs: number;
  lastTookMs?: number;
  ways: KnownJobWay[];
}
