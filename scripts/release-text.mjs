import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MOST_LINES = 20;

export function releaseText(root, version) {
  const place = `.github/release/notes/${version}.md`;
  const file = join(root, place);
  if (!existsSync(file)) throw new Error(`${place} is missing. Write what is new in ${version} there: at most ${MOST_LINES} lines, each starting with "- ".`);
  const lines = readFileSync(file, "utf8").split("\n").filter((line) => line.trim());
  if (lines.length > MOST_LINES) throw new Error(`${place} has ${lines.length} lines. Keep the ${MOST_LINES} that matter most to a person.`);
  const marked = lines.find((line) => /\*\*|`/.test(line));
  if (marked) throw new Error(`${place} has ** or a backtick, which the app shows as typed. Use plain words in this line: ${marked}`);
  return lines.join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(import.meta.dirname, "..");
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  try {
    console.log(releaseText(root, version));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
