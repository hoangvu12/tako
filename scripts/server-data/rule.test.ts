import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vite-plus/test";

import repo from "../../vite.config.ts";
import { NOT_MOVED, RAW_GLOBALS, RAW_IMPORTS, RAW_PROPERTIES, REVIEWED } from "./rule.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const oxlintPackage = createRequire(createRequire(import.meta.url).resolve("vite-plus/package.json")).resolve("oxlint/package.json");
const OXLINT = join(dirname(oxlintPackage), "bin/oxlint");
const scratch = mkdtempSync(join(tmpdir(), "server-data-rule-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const asksByItself = join(scratch, "rule.json");
writeFileSync(asksByItself, JSON.stringify({
  categories: { correctness: "off" },
  rules: {
    "no-restricted-globals": ["error", ...RAW_GLOBALS],
    "no-restricted-properties": ["error", ...RAW_PROPERTIES],
    "no-restricted-imports": ["error", { patterns: RAW_IMPORTS }],
  },
}));

const repoConfig = join(scratch, "repo.json");
writeFileSync(repoConfig, JSON.stringify({ ...repo.lint, jsPlugins: [], rules: {} }));

function refusedFiles(config: string, cwd: string, folders: string[]): Set<string> {
  const { stdout, stderr } = spawnSync(process.execPath, [OXLINT, "-c", config, "-f", "json", ...folders], { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
  if (!stdout.trimStart().startsWith("{")) throw new Error(`the linter did not answer: ${stdout}${stderr}`);
  return new Set((JSON.parse(stdout) as { diagnostics: { filename: string }[] }).diagnostics.map(({ filename }) => filename.replaceAll("\\", "/")));
}

it("a place that has moved leaves the list, and a reviewed file that no longer asks leaves REVIEWED", () => {
  const asking = refusedFiles(asksByItself, ROOT, ["apps/web/src", "apps/mobile/src"]);
  const listed = [...NOT_MOVED.reads, ...Object.values(REVIEWED).flat()];
  expect(listed.filter((file) => !asking.has(file))).toEqual([]);
  expect(listed.filter((file, at) => listed.indexOf(file) !== at), "one line for each file").toEqual([]);
});

it("refuses every way a page can ask by itself or reach inside the data layer, and lets it name an error or a type", () => {
  const screens: Record<string, string> = {
    "refused/helper.ts": 'import { api } from "@/state/api"; void api("/api/x");',
    "refused/through-the-store.ts": 'import { api as ask, useStore } from "../../state/store"; void ask(useStore);',
    "refused/other-device.ts": 'import { useDeviceApi } from "@/lib/other-device"; useDeviceApi();',
    "refused/named-device.ts": 'import { apiOf } from "./device-api"; apiOf("");',
    "refused/editor.ts": 'import { useBotEditor } from "../bot-settings/BotEditorContext"; useBotEditor();',
    "refused/editor-context.ts": 'import { BotEditorContext } from "../bot-settings/BotEditorContext"; void BotEditorContext;',
    "refused/passed-on.ts": 'export { api } from "@/state/api";',
    "refused/all-of-it.ts": 'import * as server from "@/state/api"; void server;',
    "refused/fetch.ts": 'void fetch("/api/x");',
    "refused/window-fetch.ts": 'void window.fetch("/api/x");',
    "refused/global-fetch.ts": 'void globalThis.fetch("/api/x");',
    "refused/client.ts": 'import { QueryClient } from "@tanstack/react-query"; void new QueryClient();',
    "refused/kept.ts": 'import { useKeptAnswers } from "@/state/server-data/kept-answers"; useKeptAnswers();',
    "refused/send.ts": 'import { sendTo } from "@/state/server-data/changes"; void sendTo;',
    "components/organisms/chat/ChatFindBar.tsx": 'import { sendTo } from "@/state/server-data/changes"; void sendTo;',
    "allowed/error.ts": 'import { ApiError } from "@/state/api"; void ApiError;',
    "allowed/type.ts": 'import type { api } from "@/state/api"; export type Ask = typeof api;',
    "allowed/store.ts": 'import { useStore } from "@/state/store"; useStore();',
    "allowed/named-read.ts": 'import { useBotSkills } from "@/state/server-data/bot-skills"; void useBotSkills;',
    "components/organisms/sidebar/Sidebar.tsx": 'import { api } from "@/state/api"; void api("/api/x");',
    "state/server-data/new-place.ts": 'import { useQuery } from "@tanstack/react-query"; import { sendTo } from "@/state/server-data/changes"; void [useQuery, sendTo];',
  };
  const pages = join(scratch, "apps/web/src");
  for (const [file, text] of Object.entries(screens)) {
    mkdirSync(dirname(join(pages, file)), { recursive: true });
    writeFileSync(join(pages, file), text);
  }
  const refused = Object.keys(screens).filter((file) => file.startsWith("refused/") || file === "components/organisms/chat/ChatFindBar.tsx");
  expect([...refusedFiles(repoConfig, scratch, ["apps"])].sort()).toEqual(refused.map((file) => `apps/web/src/${file}`).sort());
});
