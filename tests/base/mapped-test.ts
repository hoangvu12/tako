import { test } from "vite-plus/test";
import { mapped, type CaseOf, type LineOf, type TestNumber } from "../map/map.ts";

export type Step<Line> = <Result>(line: Line, act: () => Promise<Result>) => Promise<Result>;

export function mappedTest<T extends TestNumber, C extends CaseOf<T>>(number: T, cases: readonly C[], story: (step: Step<LineOf<T, C>>) => Promise<void>): void {
  const { says, cases: mappedCases } = mapped[number]!;
  test(`${number} ${cases.join(" ")}: ${says}`, async () => {
    const notReached = new Set<string>(cases.flatMap((one) => mappedCases[one]!));
    let underWay = "before the first step";
    try {
      await story(async (line, act) => {
        underWay = `in the step "${line}"`;
        const result = await act();
        notReached.delete(line as string);
        underWay = `after the step "${line}"`;
        return result;
      });
    } catch (error) {
      throw new Error(`${number} went red ${underWay}. Not shown to work: ${[...notReached].join(" | ")}`, { cause: error });
    }
    if (notReached.size > 0) throw new Error(`${number} ended without these steps: ${[...notReached].join(" | ")}`);
  });
}
