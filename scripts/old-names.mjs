import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const OLD_NAME = /dusk|maus|(?<!\p{L})omb(?!\p{L})/iu;

/** Where a name from before Tako stays, and why. Without `text`, the whole file may hold it. */
export const ALLOWED = [
  { file: /^scripts\/old-names\.mjs$/, why: "this list" },
  { file: /^(third_party\/|LICENSE$|docs\/LICENSING\.md$|\.github\/nightly\/README\.md$)/, why: "licence texts and the notices they ask for" },
  { file: /^README\.md$/, text: /\[dusk bot\]\([^)]*\)|the dusk bot team|\[OpenMausBot\]\([^)]*\)|^> Required Notice: .*$/gm, why: "the credit and the licence notice" },
  { file: /^\.github\/workflows\/nightly\.yml$/, text: /Forked from \[dusk bot\]\([^)]*\)/g, why: "the credit" },
  { file: /^\.github\/workflows\/nightly\.yml$/, text: /secrets\.DUSK_RELEASE_SIGNING_KEY/g, why: "a GitHub secret keeps the name it was stored under" },
  { file: /^build\/electron-builder\.yml$/, text: /^copyright: .*$|upstream OpenMausBot code/gm, why: "the copyright line" },
  { file: /./, text: /third_party"?(?:\/|, ")openmausbot(?:(?:\/|", ")OpenMausBot-Apache-2\.0\.txt)?/g, why: "the folder of the bundled licence" },
  { file: /./, text: /\bsha(?:256|384|512)-[A-Za-z0-9+/=]+/g, why: "a checksum" },
  { file: /^docs\/legal\//, why: "the original project's policies" },
  { file: /^(CHANGELOG\.md$|docs\/releases\/changelog\.json$|docs\/ui-audit-)/, why: "history" },
  { file: /^apps\/web\/src\/locales\/source-hashes\.json$/, why: "written again at the next release" },
  { file: /^apps\/web\/src\/locales\/de\.json$/, text: /\bMaus\b/g, why: "the German word for a computer mouse" },
  { file: /^apps\/mobile\/store\/(compose\.ts|story\.mjs)$/, text: /"dusk"/g, why: "the time of day" },
  { file: /^apps\/server\/(team-library(\.test)?|every-action\.e2e\.test)\.ts$/, text: /milind-soni\/openmausbot-teams|openmaus(?:\\?\.|\.team|\.catalog)|\.mausteam\.json/g, why: "the public team library this app reads belongs to another project" },
  {
    file: /^(\.github\/ISSUE_TEMPLATE\/|SECURITY\.md$|CODE_OF_CONDUCT\.md$|apps\/mobile\/scripts\/asc\.mjs$|apps\/mobile\/store\/|docs\/|scripts\/(release-notes|release-manifest|live-scenarios|workflow-eval\/run)\.)/,
    text: /[\w@./:-]*\bdusk\.bot\b[\w/.#:-]*/g, why: "an address on the original project's site",
  },
];

/** The places in `text` that ALLOWED lets stand, or "all". */
export function allowedSpans(file, text) {
  const spans = [];
  for (const { file: files, text: words } of ALLOWED) {
    if (!files.test(file)) continue;
    if (!words) return "all";
    for (const match of text.matchAll(words)) spans.push([match.index, match.index + match[0].length]);
  }
  return spans;
}

export function oldNamesIn(file, text) {
  const spans = allowedSpans(file, text);
  if (spans === "all") return [];
  const rest = spans.reduce((now, [from, to]) => now.slice(0, from) + now.slice(from, to).replace(/[^\n]/g, " ") + now.slice(to), text);
  return rest.split("\n").flatMap((line, at) => OLD_NAME.test(line) ? [`${file}:${at + 1}: ${line.trim().slice(0, 160)}`] : []);
}

export const trackedFiles = (root) => execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\0").filter(Boolean);

/** The file's text, or null for a picture, another binary file or a link. */
export function textOf(root, file) {
  const path = join(root, file);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
  const bytes = readFileSync(path);
  return bytes.subarray(0, 8000).includes(0) ? null : bytes.toString("utf8");
}

export function oldNames(root) {
  return trackedFiles(root).flatMap((file) => [
    ...(allowedSpans(file, "") !== "all" && OLD_NAME.test(file.replace("third_party/openmausbot", "")) ? [`${file}: the file's own name`] : []),
    ...oldNamesIn(file, textOf(root, file) ?? ""),
  ]);
}
