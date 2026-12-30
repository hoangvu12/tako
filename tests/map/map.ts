export interface MappedTest {
  says: string;
  code: readonly string[];
  cases: Readonly<Record<string, readonly string[]>>;
}

export const MAP = {} as const satisfies Record<string, MappedTest>;

export type TestNumber = keyof typeof MAP;
export type CaseOf<T extends TestNumber> = keyof (typeof MAP)[T]["cases"] & string;
export type LineOf<T extends TestNumber, C extends CaseOf<T>> = (typeof MAP)[T]["cases"][C] extends readonly (infer Line)[] ? Line : never;

export const mapped: Readonly<Record<string, MappedTest>> = MAP;
