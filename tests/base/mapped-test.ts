import { test } from "vite-plus/test";
import { mapped, type CaseOf, type LineOf, type TestNumber } from "../map/map.ts";
import { LeftOut } from "./left-out.ts";
import { endsInTime, startTimeLeft } from "./time-left.ts";
import { unlessSomebodyComplains, whatWasSeen } from "./witness.ts";

export type Step<Line> = <Result>(line: Line, act: () => Promise<Result>) => Promise<Result>;

export function mappedTest<T extends TestNumber, C extends CaseOf<T>>(number: T, cases: readonly C[], story: (step: Step<LineOf<T, C>>) => Promise<void>, thisTime = "", longestMs?: number): void {
  const { says, cases: mappedCases } = mapped[number]!;
  test(`${number} ${cases.join(" ")}: ${says}${thisTime && ` (${thisTime})`}`, longestMs ? { timeout: longestMs } : {}, async ({ task, skip }) => {
    const notReached = new Set<string>(cases.flatMap((one) => mappedCases[one]!));
    startTimeLeft(task.timeout);
    let underWay = "before the first step";
    try {
      await unlessSomebodyComplains(() => endsInTime(story(async (line, act) => {
        underWay = `in the step "${line}"`;
        notReached.add(line as string);
        const result = await act();
        notReached.delete(line as string);
        underWay = `after the step "${line}"`;
        return result;
      })));
    } catch (error) {
      if (error instanceof LeftOut) {
        console.log(`${number} is left out: ${error.message}`);
        Object.assign(task.meta, { leftOutBecause: error.message });
        skip(error.message);
      }
      throw new Error(`${number} went red ${underWay}. Not shown to work: ${[...notReached].join(" | ")}\n\n${(error as Error).message}\n\n${await whatWasSeen()}\n`, { cause: error });
    }
    if (notReached.size > 0) throw new Error(`${number} ended without these steps: ${[...notReached].join(" | ")}`);
  });
}
