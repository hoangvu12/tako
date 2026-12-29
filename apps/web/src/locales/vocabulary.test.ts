import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vite-plus/test";

import { PROVIDER_NAME as RETIRED_PROVIDER, PROVIDER_WORD } from "../../../../scripts/provider-names.ts";
import { maySay } from "../../../../scripts/testing/may-say.ts";
import en from "./en.json";
import { locales } from "./index";

const RETIRED: ReadonlyArray<readonly [string, RegExp, string]> = [
  ["Cloud box", /Cloud box/i, "cloud desktop"],
  ["Hosted desktop", /Hosted desktop/i, "cloud desktop"],
  ["Cloud VM", /Cloud VM/i, "cloud desktop"],
  [PROVIDER_WORD, RETIRED_PROVIDER, "cloud desktop"],
  ["Cloud dashboard", /Cloud dashboard/i, "Plan page"],
  ["Connect to my Cloud", /Connect to my Cloud/i, "Open the Cloud"],
  ["your Cloud", /\b[Yy]our Cloud\b(?! plan| account| sign-in| subscription)/, "the Cloud"],
  ["my Cloud", /\bmy Cloud\b/, "the Cloud"],
  ["Local (this computer)", /Local \(this computer\)/, "This computer"],
  ["Cloud as a choice of computer", /\b(?:[Cc]hoose|[Ss]elect) Cloud\b(?! computer| desktop)|\bAuto, Cloud\b(?! computer| desktop)|, Cloud, /, "Cloud desktop"],
  ["T3", /\bT3\b/, "no other app's name"],
];

function retiredIn(text: string): string[] {
  return RETIRED.filter(([, pattern]) => pattern.test(text)).map(([word, , use]) => `"${word}" (say ${use})`);
}

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const SCANNED = ["apps/web/src", "apps/server", "apps/desktop", "packages/shared"];
// Test fixtures and generated output are not copy anyone reads.
const SKIPPED_DIRS = new Set(["node_modules", "resources", "testing", "dist"]);
const isSource = (name: string) => /\.(?:ts|tsx|mjs|cjs|js)$/.test(name) && !/\.test\.|\.node-test\.|\.d\.ts$/.test(name);

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIPPED_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (isSource(name)) yield path;
  }
}

const saysRetired = (text: string) => RETIRED.some(([, pattern]) => pattern.test(text));

function literals(path: string, source: string): Array<{ line: number; text: string }> {
  const kind = path.endsWith(".tsx") ? ts.ScriptKind.TSX : /\.(?:mjs|cjs|js)$/.test(path) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false, kind);
  const found: Array<{ line: number; text: string }> = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      found.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, text: node.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function hardcodedFindings(): Array<{ file: string; line: number; text: string; what: string[] }> {
  const found: Array<{ file: string; line: number; text: string; what: string[] }> = [];
  for (const top of SCANNED) {
    for (const path of sources(join(ROOT, top))) {
      const source = readFileSync(path, "utf8");
      if (!maySay(source, saysRetired)) continue;
      const file = relative(ROOT, path).split("\\").join("/");
      for (const { line, text } of literals(path, source)) {
        const what = retiredIn(text);
        if (what.length > 0) found.push({ file, line, text, what });
      }
    }
  }
  return found;
}

describe("one name per thing", () => {
  it("English copy uses the Cloud, Cloud desktop, This computer and Plan page", () => {
    const offending = Object.entries(en as Record<string, string>)
      .flatMap(([key, value]) => [...(RETIRED_PROVIDER.test(key) ? retiredIn(key) : []), ...retiredIn(value)].map((what) => `${key}: ${what}`));
    expect(offending).toEqual([]);
  });

  it("translations never show retired provider names or T3", () => {
    const offending = Object.entries(locales).filter(([code]) => code !== "en").flatMap(([code, pack]) =>
      Object.entries(pack)
        .filter(([key, value]) => /\bT3\b/.test(value!) || RETIRED_PROVIDER.test(key) || RETIRED_PROVIDER.test(value!))
        .map(([key]) => `${code}: ${key}`));
    expect([...new Set(offending)]).toEqual([]);
  });

  it("hard-coded strings in src, server, electron and shared use the same words", () => {
    const offending = hardcodedFindings()
      .flatMap(({ file, line, text, what }) => what.map((one) => `${file}:${line}: ${one}: ${JSON.stringify(text.trim().slice(0, 120))}`));
    expect(offending).toEqual([]);
  });

  it("copy that points at a control names it exactly as the control is labelled", () => {
    const e = en as Record<string, string>;
    const source = (file: string) => readFileSync(join(ROOT, file), "utf8");
    // the places popup says This Mac on macOS, by the coordinator's call; elsewhere it matches the app's copy
    const thisComputer = /platform === "darwin" \? "This Mac" : "([^"]+)"/.exec(source("apps/desktop/environments.cjs"))?.[1];
    const serverMenuLocal = /\{ label: "([^"]+)", type: "radio", checked: !active/.exec(source("apps/desktop/menu.mjs"))?.[1];
    // compared without case: native menus and saved names keep their own capitals
    const lower = (text: string | undefined) => text?.toLowerCase();
    expect([thisComputer, serverMenuLocal].map(lower)).toEqual([e["place.local"], e["place.local"]].map(lower));
  });

  it("the check catches every retired provider mention and lets the names in use through", () => {
    for (const bad of [
      "Cloud box", "Hosted desktop", "Run it in its cloud VM", `${PROVIDER_WORD} cloud runner`,
      "Open your Cloud dashboard", "Connect to my Cloud", "Your Cloud is ready", "Let my Cloud use this Mac",
      "Local (this computer)", "Choose Cloud to wake", "Auto, Cloud or Browser", "including one from T3",
      `Auto uses this ${PROVIDER_WORD}`, `New ${PROVIDER_WORD} computer`, `${PROVIDER_WORD}s`, PROVIDER_WORD.toUpperCase(), `place.${PROVIDER_WORD.toLowerCase()}.title`,
      `Add a ${PROVIDER_WORD} API key in Settings → API keys`, `Connect ${PROVIDER_WORD}`, `Check ${PROVIDER_WORD.toLowerCase()}.dev`,
      `Bots here can get their own cloud desktops from ${PROVIDER_WORD}, a paid service`, `Cloud desktops by ${PROVIDER_WORD}`,
    ]) expect(retiredIn(bad), bad).not.toEqual([]);
    for (const good of [
      "Open My Cloud", "Open the Cloud", "Choose Cloud desktop to wake", "Auto, Cloud desktop or Browser",
      "Included with your Cloud plan",
      "Local VM", "Open your Plan page",
    ]) expect(retiredIn(good), good).toEqual([]);
  });
});
