import secondsHeld from "./browser-job-seconds.json" with { type: "json" };
import weights from "./browser-suite-weights.json" with { type: "json" };
import { planShards } from "./duration-sequencer.ts";
import { endToEndTests, filesReachedFrom, sourceOf } from "./import-graph.ts";

export const RUN_BY_THEMSELVES = [
  "scripts/testing/chat-gallery.e2e.test.ts",
  "scripts/testing/dead-clicks.e2e.test.ts",
  "scripts/testing/web-app-ui.e2e.test.ts",
];

if (import.meta.main) {
  const jobs = Object.keys(secondsHeld);
  const job = jobs.indexOf(process.argv[2] ?? "");
  if (job < 0) throw new Error(`usage: browser-suites.ts "<${jobs.join(" | ")}>"`);
  const readsTheSwitch = (file: string) => sourceOf(file).includes("process.env.TAKO_UI_E2E");
  const files = endToEndTests().filter((file) => !RUN_BY_THEMSELVES.includes(file) && [...filesReachedFrom(file)].some(readsTheSwitch));
  const { shardOf } = planShards(files, weights, jobs.length, Object.values(secondsHeld));
  console.log(files.filter((_, index) => shardOf[index] === job).join("\n"));
}
