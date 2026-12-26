import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, it } from "vite-plus/test";
import { parse } from "yaml";

import { endToEndTests, filesReachedFrom } from "./import-graph.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OPENS_A_BROWSER = ["scripts/testing/chat-gallery/cdp.ts", "scripts/testing/control-tako-ui.ts"];
const SERVER_LAUNCHER = "scripts/control-tako.ts";
const HAS_ANOTHER_SWITCH: Record<string, string> = {
  "apps/server/designs-export.e2e.test.ts": "TAKO_CDP_CHROME",
  "scripts/testing/electron-cards.e2e.test.ts": "TAKO_ELECTRON_E2E",
  "scripts/testing/electron-desktop-commands.e2e.test.ts": "TAKO_ELECTRON_E2E",
};

interface BrowserJob { strategy: { matrix: { include: { name: string }[] } }; steps: { run?: string }[] }

it("runs every test that opens a browser in one of main's browser jobs", async () => {
  const { browser } = (parse(readFileSync(new URL("../../.github/workflows/main.yml", import.meta.url), "utf8")) as { jobs: { browser: BrowserJob } }).jobs;
  const parts = browser.strategy.matrix.include.map(({ name }) => name).filter((name) => /^\d+\/\d+$/.test(name));
  const inParts = await Promise.all(parts.map(async (part) =>
    (await promisify(execFile)(process.execPath, ["--experimental-strip-types", "scripts/testing/browser-suites.ts", part], { cwd: ROOT })).stdout.trim().split("\n")));
  const byThemselves = browser.steps.flatMap(({ run }) => run?.match(/\S+\.e2e\.test\.ts/g) ?? []);
  const run = new Set([...inParts.flat(), ...byThemselves]);

  const inNoJob = endToEndTests().filter((file) => {
    const reached = filesReachedFrom(file, { stopAt: [SERVER_LAUNCHER] });
    return OPENS_A_BROWSER.some((opener) => reached.has(opener)) && !run.has(file);
  });
  expect(inNoJob, "These open a browser but no browser job of main.yml runs them. Turn each on with TAKO_UI_E2E (import UI_E2E_ENABLED from launched-ui.ts), or list its own switch in HAS_ANOTHER_SWITCH.")
    .toEqual(Object.keys(HAS_ANOTHER_SWITCH));
});
