import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { parse } from "yaml";

const directory = new URL("../.github/workflows/", import.meta.url);
const workflows = readdirSync(directory).filter((file) => /\.ya?ml$/.test(file)).map((file) => ({ file, text: readFileSync(new URL(file, directory), "utf8") }));

describe("the repo's workflows", () => {
  it("pins every external action to a full commit SHA", () => {
    const action = parse(readFileSync(new URL("../.github/actions/nightly-tree/action.yml", import.meta.url), "utf8")) as { runs: { steps: { uses?: string }[] } };
    const steps = [...workflows.flatMap(({ text }) => Object.values((parse(text) as { jobs: Record<string, { steps?: { uses?: string }[] }> }).jobs)
      .flatMap((job) => job.steps ?? [])), ...action.runs.steps];
    const uses = steps.flatMap((step) => (step.uses && !step.uses.startsWith("./") ? [step.uses] : []));
    expect(uses.length).toBeGreaterThan(0);
    for (const used of uses) expect(used).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
  });

  it("starts no paid desktop-provider VM from any workflow", () => {
    const onProvider = workflows.filter(({ text }) => /runs-on:[^\n]*instabox|'instabox(?:-\w+)?'/i.test(text)).map(({ file }) => file);
    expect(onProvider).toEqual([]);
  });
});
