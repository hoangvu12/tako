export interface MappedTest {
  says: string;
  code: readonly string[];
  cases: Readonly<Record<string, readonly string[]>>;
}

export const MAP = {
  "T-F7": {
    says: "A reminder comes at its time, once; a cancelled one never comes",
    code: ["apps/server/wait", "apps/server/routes/wait", "apps/server/routine", "apps/server/routes/routine", "apps/server/due-timer.ts", "packages/shared/wait", "packages/shared/routine"],
    cases: {
      "F4.1": ["A reminder comes once, at its time", "A cancelled one never comes"],
    },
  },
} as const satisfies Record<string, MappedTest>;

export type TestNumber = keyof typeof MAP;
export type CaseOf<T extends TestNumber> = keyof (typeof MAP)[T]["cases"] & string;
export type LineOf<T extends TestNumber, C extends CaseOf<T>> = (typeof MAP)[T]["cases"][C] extends readonly (infer Line)[] ? Line : never;

export const mapped: Readonly<Record<string, MappedTest>> = MAP;
