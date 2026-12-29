import { isServerLineKey } from "../../apps/server/server-line-keys.ts";
import { planShards, secondsBy, type ShardWeights } from "./duration-sequencer.ts";
import { filesReachedFrom, sourceOf, stepsFrom } from "./import-graph.ts";
import { nearestTests } from "./nearest-tests.ts";

const SECONDS_PER_PART = 2100;
const LOADING_SECONDS_PER_FILE = 1.2;
const PART_COUNTS = [1, 2, 4, 8];
const LANGUAGE_FILE = /^apps\/web\/src\/locales\/(?!source-hashes\.json$)[\w-]+\.json$/;
const OPENS_LANGUAGE_FILES = /["'`][^"'`\n]*web\/src\/locales\/(?:[\w-]+\.json)?["'`]/;
const SERVER_LINE_LIST = "apps/server/server-line-keys.ts";
const SERVER_READS_LANGUAGES_IN = ["apps/server/server-lines.ts", "apps/server/server-line-packs.ts"];

type ReadText = (file: string) => string;
export type LanguageChange = "no language file changed" | "only page words changed" | "a line the server can say changed" | "cannot tell which lines changed";

interface Branch {
  tests: readonly string[];
  changed: readonly string[];
  together: readonly string[];
  weights: ShardWeights;
  before: ReadText;
  after: ReadText;
}

function changedKeys(before: string, after: string): string[] {
  const [old, now] = [before, after].map((text) => JSON.parse(text) as Record<string, string>);
  return Object.keys({ ...old, ...now }).filter((key) => old![key] !== now![key]);
}

function languageChange({ changed, before, after }: Branch): LanguageChange {
  const files = changed.filter((file) => LANGUAGE_FILE.test(file));
  if (files.length === 0) return "no language file changed";
  const listMadeOf = filesReachedFrom(SERVER_LINE_LIST);
  if (changed.some((file) => listMadeOf.has(file))) return "cannot tell which lines changed";
  try {
    const keys = files.flatMap((file) => changedKeys(before(file), after(file)));
    return keys.some(isServerLineKey) ? "a line the server can say changed" : "only page words changed";
  } catch {
    return "cannot tell which lines changed";
  }
}

export function testsAround(branch: Branch): { files: string[]; language: LanguageChange } {
  const { tests, changed, together, weights } = branch;
  const language = languageChange(branch);
  const onlyPageWords = language === "only page words changed";
  const reached = stepsFrom(changed, (file, importer) => onlyPageWords && LANGUAGE_FILE.test(file) && SERVER_READS_LANGUAGES_IN.includes(importer));
  const steps = new Map([...stepsFrom(changed)].filter(([file]) => reached.has(file)));
  const openers = onlyPageWords ? tests.filter((test) => OPENS_LANGUAGE_FILES.test(sourceOf(test))) : [];
  return { files: nearestTests({ tests, steps, together: [...together, ...openers], secondsOf: secondsBy(weights) }), language };
}

export function partsFor(files: readonly string[], weights: ShardWeights): { seconds: number; count: number } {
  const [testSeconds] = planShards(files, weights, 1).loads;
  const seconds = testSeconds! + files.length * LOADING_SECONDS_PER_FILE;
  return { seconds, count: files.length === 0 ? 0 : PART_COUNTS.find((parts) => seconds / parts <= SECONDS_PER_PART) ?? PART_COUNTS.at(-1)! };
}
