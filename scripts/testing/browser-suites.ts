import weights from "./browser-suite-weights.json" with { type: "json" };
import { planShards } from "./duration-sequencer.ts";
import { endToEndTests, filesReachedFrom, sourceOf } from "./import-graph.ts";

const RUN_BY_THEMSELVES = [
  "scripts/testing/chat-gallery.e2e.test.ts",
  "scripts/testing/dead-clicks.e2e.test.ts",
  "scripts/testing/web-app-ui.e2e.test.ts",
];

const [part, parts] = process.argv[2]!.split("/").map(Number) as [number, number];
const readsTheSwitch = (file: string) => sourceOf(file).includes("process.env.TAKO_UI_E2E");
const files = endToEndTests().filter((file) => !RUN_BY_THEMSELVES.includes(file) && [...filesReachedFrom(file)].some(readsTheSwitch));
const { shardOf } = planShards(files, weights, parts);
console.log(files.filter((_, index) => shardOf[index] === part - 1).join("\n"));
