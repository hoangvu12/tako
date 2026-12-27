import { TestRunner, type RunnerTestCase } from "vite-plus/test";

const MARK = "leavesCardsOpen";

export function leaveCardsOpen(): void {
  Object.assign(TestRunner.getCurrentTest()!.meta, { [MARK]: true });
}

export const leavesCardsOpen = (test: RunnerTestCase): boolean => MARK in test.meta;
