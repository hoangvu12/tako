import { createVitest } from "vite-plus/test/node";
import { mapped } from "../../tests/map/map.ts";

const vitest = await createVitest("test", { run: true, watch: false, project: ["integration", "whole-app"] });
for (const project of vitest.projects) project.config.globalSetup = [];
const { testModules, unhandledErrors } = await vitest.collect([], { staticParse: false });
await vitest.close();

const unread = [...unhandledErrors, ...testModules.flatMap((module) => module.errors())].map((error) => `a test file can't be read: ${(error as Error).message}`);
const tests = testModules.flatMap((module) => [...module.children.allTests()].map(({ name, options }) => ({ file: module.relativeModuleId, name, mode: options.mode })));
const cases = Object.entries(mapped).flatMap(([number, test]) => Object.keys(test.cases).map((one) => `${number} ${one}`));
const walkedBy = (name: string) => {
  const [number, ...walked] = name.split(":")[0]!.split(" ");
  return walked.map((one) => `${number} ${one}`);
};
const walked = new Set(tests.filter(({ mode }) => mode === "run").flatMap(({ name }) => walkedBy(name)));
const problems = [
  ...unread,
  ...tests.filter(({ mode }) => mode !== "run").map(({ file, name, mode }) => `${file}: "${name}" does not run (${mode}); a test runs or goes`),
  ...tests.filter(({ name }) => !walkedBy(name).some((one) => cases.includes(one))).map(({ file, name }) => `${file}: "${name}" opens with no line of tests/map/map.ts; write it with mappedTest()`),
  ...cases.filter((one) => !walked.has(one)).map((one) => `tests/map/map.ts: no running test walks ${one}`),
];
for (const problem of problems) console.error(problem);
console.log(`${cases.length} cases on the map, ${tests.length} tests in tests/`);
process.exit(problems.length > 0 ? 1 : 0);
