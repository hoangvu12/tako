const STEPS_AT_MOST = 3;
const SECONDS_BESIDE_THE_CHANGED_TESTS = 800;

const beside = (file: string) => file.replace(/(?:\.[\w-]+)*\.[cm]?[jt]sx?$/, "");

type Change = {
  tests: readonly string[];
  steps: ReadonlyMap<string, number>;
  together: readonly string[];
  secondsOf: (test: string) => number;
};

/** The changed tests, then the nearest to the change, the quickest first, for as long as the time lasts. */
export function nearestTests({ tests, steps, together, secondsOf }: Change): string[] {
  const changedNames = new Set([...steps].filter(([, away]) => away === 0).map(([file]) => beside(file)));
  const stepsTo = (test: string) => steps.get(test) === 0 ? 0 : together.includes(test) || changedNames.has(beside(test)) ? 1 : steps.get(test) ?? Infinity;
  const near = tests.map((test) => ({ test, away: stepsTo(test), seconds: secondsOf(test) }))
    .filter(({ away }) => away <= STEPS_AT_MOST)
    .sort((a, b) => a.away - b.away || a.seconds - b.seconds || a.test.localeCompare(b.test));
  let left = SECONDS_BESIDE_THE_CHANGED_TESTS;
  return near.filter(({ away, seconds }) => {
    if (away === 0) return true;
    if (seconds > left) return false;
    left -= seconds;
    return true;
  }).map(({ test }) => test).sort();
}
