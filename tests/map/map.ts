export interface MappedTest {
  says: string;
  code: readonly string[];
  cases: Readonly<Record<string, readonly string[]>>;
}

const ROUTINES = ["apps/server/routine", "apps/server/routes/routine", "apps/server/due-timer.ts", "packages/shared/routine"] as const;

export const MAP = {
  "T-F7": {
    says: "A reminder comes at its time, once; a cancelled one never comes",
    code: ["apps/server/wait", "apps/server/routes/wait", "packages/shared/wait", ...ROUTINES],
    cases: {
      "F4.1": ["A reminder comes once, at its time", "A cancelled one never comes", "One due while Tako was off comes once, after the start"],
    },
  },
  "T-F1": {
    says: "A routine runs at its time, once, also over a clock change; paused or deleted it never runs again",
    code: ROUTINES,
    cases: {
      "F1.1": ["A routine runs once, at its time, and its answer stands in the chat", "Paused or deleted, it never runs again"],
      "F1.5": ["9 o'clock stays 9 o'clock over a clock change"],
    },
  },
  "T-F4": {
    says: "A routine asked for in the chat, tested, changed and run from its page",
    code: ["apps/web/src/components/organisms/routines", "apps/web/src/lib/routine", "apps/web/src/lib/automations", "apps/server/dry-run", ...ROUTINES],
    cases: {
      "F1.6": [
        "A routine asked for in the chat has a page of its own",
        "Test reads, and sends or changes nothing",
        "Run now does the work, and the run stands under Recent runs",
        "The changed time stays",
      ],
    },
  },
  "T-F2": {
    says: "A routine's time came while Tako was off, or Tako was killed in the middle of a run",
    code: ROUTINES,
    cases: {
      "F1.2": ["An hour late it runs once", "Thirteen hours late it does not run and is shown as missed"],
      "F1.3": ["What it had already sent is not sent again"],
    },
  },
} as const satisfies Record<string, MappedTest>;

export type TestNumber = keyof typeof MAP;
export type CaseOf<T extends TestNumber> = keyof (typeof MAP)[T]["cases"] & string;
export type LineOf<T extends TestNumber, C extends CaseOf<T>> = (typeof MAP)[T]["cases"][C] extends readonly (infer Line)[] ? Line : never;

export const mapped: Readonly<Record<string, MappedTest>> = MAP;
