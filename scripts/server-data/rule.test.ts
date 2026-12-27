import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vite-plus/test";

import { NOT_MOVED, NOT_MOVED_FIRST, RAW_GLOBALS, RAW_IMPORTS, RAW_PROPERTIES, REVIEWED } from "./rule.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const oxlintPackage = createRequire(createRequire(import.meta.url).resolve("vite-plus/package.json")).resolve("oxlint/package.json");
const OXLINT = join(dirname(oxlintPackage), "bin/oxlint");
const scratch = mkdtempSync(join(tmpdir(), "server-data-rule-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const config = join(scratch, "rule.json");
writeFileSync(config, JSON.stringify({
  categories: { correctness: "off" },
  rules: {
    "no-restricted-globals": ["error", ...RAW_GLOBALS],
    "no-restricted-properties": ["error", ...RAW_PROPERTIES],
    "no-restricted-imports": ["error", { patterns: RAW_IMPORTS }],
  },
}));

function filesThatAskByThemselves(cwd: string, folders: string[]): Set<string> {
  const { stdout, stderr } = spawnSync(process.execPath, [OXLINT, "-c", config, "-f", "json", ...folders], { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
  if (!stdout.trimStart().startsWith("{")) throw new Error(`the linter did not answer: ${stdout}${stderr}`);
  return new Set((JSON.parse(stdout) as { diagnostics: { filename: string }[] }).diagnostics.map(({ filename }) => filename.replaceAll("\\", "/")));
}

it("no place joins the ones that still ask the server by themselves", () => {
  for (const kind of ["reads", "writes"] as const) {
    const added = NOT_MOVED[kind].filter((file) => !NOT_MOVED_FIRST[kind].includes(file));
    expect(added, "a new place reads through apps/web/src/state/server-data/, never through a line in not-moved.json").toEqual([]);
  }
});

it("a place that has moved leaves the list, and a reviewed file that no longer asks leaves REVIEWED", () => {
  const asking = filesThatAskByThemselves(ROOT, ["apps/web/src", "apps/mobile/src"]);
  const listed = [...NOT_MOVED.reads, ...NOT_MOVED.writes, ...Object.values(REVIEWED).flat()];
  expect(listed.filter((file) => !asking.has(file))).toEqual([]);
  expect(listed.filter((file, at) => listed.indexOf(file) !== at), "one line for each file").toEqual([]);
});

it("refuses every way a screen can ask by itself, and lets it name an error or a type", () => {
  const screens: Record<string, string> = {
    "refused/helper.ts": 'import { api } from "@/state/api"; void api("/api/x");',
    "refused/through-the-store.ts": 'import { api as ask, useStore } from "../../state/store"; void ask(useStore);',
    "refused/other-device.ts": 'import { useDeviceApi } from "@/lib/other-device"; useDeviceApi();',
    "refused/named-device.ts": 'import { apiOf } from "./device-api"; apiOf("");',
    "refused/editor.ts": 'import { useBotEditor } from "../bot-settings/BotEditorContext"; useBotEditor();',
    "refused/passed-on.ts": 'export { api } from "@/state/api";',
    "refused/all-of-it.ts": 'import * as server from "@/state/api"; void server;',
    "refused/fetch.ts": 'void fetch("/api/x");',
    "refused/window-fetch.ts": 'void window.fetch("/api/x");',
    "refused/global-fetch.ts": 'void globalThis.fetch("/api/x");',
    "allowed/error.ts": 'import { ApiError } from "@/state/api"; void ApiError;',
    "allowed/type.ts": 'import type { api } from "@/state/api"; export type Ask = typeof api;',
    "allowed/store.ts": 'import { useStore } from "@/state/store"; useStore();',
  };
  for (const [file, text] of Object.entries(screens)) {
    mkdirSync(dirname(join(scratch, file)), { recursive: true });
    writeFileSync(join(scratch, file), text);
  }
  expect([...filesThatAskByThemselves(scratch, ["refused", "allowed"])].sort()).toEqual(Object.keys(screens).filter((file) => file.startsWith("refused/")).sort());
});
