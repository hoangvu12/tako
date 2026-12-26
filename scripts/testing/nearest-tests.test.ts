import { expect, it } from "vite-plus/test";
import { nearestTests } from "./nearest-tests.ts";

const pick = (steps: Record<string, number>, seconds: Record<string, number> = {}, together: string[] = [], others: string[] = []) => nearestTests({
  tests: [...Object.keys(steps).filter((file) => file.includes(".test.")), ...together, ...others],
  steps: new Map(Object.entries(steps)), together, secondsOf: (test) => seconds[test] ?? 1,
});

it("keeps tests up to three imports away and the one beside a changed file that imports nothing of it", () => {
  expect(pick({ "a/mail.ts": 0, "a/one.test.ts": 1, "a/three.test.ts": 3, "a/four.test.ts": 4 }, {}, [], ["a/mail.e2e.test.ts", "a/mailbox.test.ts"]))
    .toEqual(["a/mail.e2e.test.ts", "a/one.test.ts", "a/three.test.ts"]);
});

it("runs every changed test, however slow, and fills the time with the nearest and quickest others", () => {
  expect(pick(
    { "changed.test.ts": 0, "slow.test.ts": 1, "quick.test.ts": 1, "far.test.ts": 2, "farther.test.ts": 3 },
    { "changed.test.ts": 5000, "slow.test.ts": 700, "quick.test.ts": 50, "far.test.ts": 60, "farther.test.ts": 40 },
  )).toEqual(["changed.test.ts", "farther.test.ts", "quick.test.ts", "slow.test.ts"]);
});

it("takes a test that often changed together with the change before one two imports away", () => {
  expect(pick({ "two.test.ts": 2 }, { "two.test.ts": 500, "together.e2e.test.ts": 500 }, ["together.e2e.test.ts"])).toEqual(["together.e2e.test.ts"]);
});
