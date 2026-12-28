/** Words of a saved job: plain text, or the name of something that changes from one time to the next. */
export type JobWords = ReadonlyArray<string | { blank: string }>;

export interface KnownJobRow {
  id: string;
  title: string;
  /** The program's window, or the website's own name, else its title, else its host. */
  where: string;
  on: "website" | "program";
  /** Computers it went through on. A website's job works from any computer. */
  computers: string[];
  isReadyForRoutines: boolean;
  learnedAt: number;
  usedAt?: number;
}

/** Where a thing without a name is. */
export interface KnownJobSpot {
  /** Its part of the window. */
  at?: `${"top" | "middle" | "bottom"}-${"left" | "middle" | "right"}`;
  /** The nearest words on its line: it stands right of `rightOf` and left of `leftOf`. */
  rightOf?: JobWords;
  leftOf?: JobWords;
  /** The words of its row, when nothing stands on its line. */
  inRow?: JobWords;
}

export interface KnownJobStep {
  do: "open" | "press" | "type" | "choose" | "key" | "scroll" | "wait" | "read";
  name?: JobWords;
  /** button, link, textbox and so on. */
  kind?: string;
  /** Set for a thing without a name. */
  nameless?: KnownJobSpot;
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
  /** The one used last first. `system` is the computer's own, a website's too. */
  workedOn: Array<{ computerId: string; computer: string; system: string; times: number; lastAt: number; isReadyForRoutines: boolean }>;
}

export interface KnownJob extends KnownJobRow {
  changes: string[];
  firstTookMs: number;
  lastTookMs?: number;
  ways: KnownJobWay[];
  /** Set while the last run did not go through: the way it took and the step it stopped at, counted from 1. */
  stoppedLastTime?: { system: string; step: number };
}
