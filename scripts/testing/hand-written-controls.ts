import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../../", import.meta.url);
const LIST = new URL("hand-written-controls.json", import.meta.url);
const PAGE_CODE = ["apps/web/src", "apps/mobile/src"];

const KINDS = {
  control: {
    name: "hand-written control",
    find: /<(?:motion\.|m\.)?(?:button|input(?!(?=[^>]*\btype="file")[^>]*[\s"]hidden\b)|textarea|select|dialog)\b|createElement\(\s*["'](?:button|input|textarea|select|dialog)["']/g,
  },
  popup: {
    name: "hand-written popup, tab or switch",
    find: /(?<!\[)\brole=(?:\{\s*)?["'](?:alertdialog|checkbox|combobox|dialog|listbox|menu|menubar|menuitem|menuitemcheckbox|menuitemradio|option|radio|radiogroup|slider|switch|tab|tablist|tabpanel|tooltip|tree|treeitem)["']/g,
  },
} as const;

type Kind = keyof typeof KINDS;
type Counts = Partial<Record<Kind, number>>;

const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");

export function handWritten(text: string): Counts {
  const code = withoutComments(text);
  const found = Object.entries(KINDS).map(([kind, { find }]) => [kind, code.match(find)?.length ?? 0] as const);
  return Object.fromEntries(found.filter(([, count]) => count > 0));
}

export function grown(found: Record<string, Counts>, listed: Record<string, Counts>): string[] {
  return Object.entries(found).flatMap(([file, counts]) => (Object.entries(counts) as [Kind, number][])
    .filter(([kind, count]) => count > (listed[file]?.[kind] ?? 0))
    .map(([kind, count]) => `${file}: ${count} × ${KINDS[kind].name}, ${listed[file]?.[kind] ?? 0} allowed`));
}

export function handWrittenInTheApp(): Record<string, Counts> {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", ...PAGE_CODE], { cwd: ROOT, encoding: "utf8" }).split("\n")
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.includes("/testing/"))
    .filter((file) => existsSync(new URL(file, ROOT)));
  const counted = [...new Set(files)].sort().map((file) => [file, handWritten(readFileSync(new URL(file, ROOT), "utf8"))] as const);
  return Object.fromEntries(counted.filter(([, counts]) => Object.keys(counts).length > 0));
}

export const listedControls = (): Record<string, Counts> => JSON.parse(readFileSync(LIST, "utf8"));

const total = (counts: Record<string, Counts>, kind: Kind) => Object.values(counts).reduce((sum, one) => sum + (one[kind] ?? 0), 0);

function shortenTheList() {
  const now = handWrittenInTheApp();
  const before = listedControls();
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const [was, is] = [total(before, kind), total(now, kind)];
    if (is > was) throw new Error(`${KINDS[kind].name}: ${is}, and the list allows ${was}. Use an atom instead, and build a missing atom on UI SDK.`);
    process.stdout.write(`${KINDS[kind].name}: ${was} to ${is}\n`);
  }
  writeFileSync(LIST, `{\n${Object.entries(now).map(([file, counts]) => `  ${JSON.stringify(file)}: ${JSON.stringify(counts)}`).join(",\n")}\n}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) shortenTheList();
