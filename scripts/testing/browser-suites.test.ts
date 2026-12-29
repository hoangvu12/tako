import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, it } from "vite-plus/test";
import { parse } from "yaml";

import secondsHeld from "./browser-job-seconds.json" with { type: "json" };
import { endToEndTests, filesReachedFrom } from "./import-graph.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OPENS_A_BROWSER = ["scripts/testing/chat-gallery/cdp.ts", "scripts/testing/control-tako-ui.ts"];
const SERVER_LAUNCHER = "scripts/control-tako.ts";
const HAS_ANOTHER_SWITCH: Record<string, string> = {
  "apps/server/designs-export.e2e.test.ts": "TAKO_CDP_CHROME",
  "scripts/testing/electron-cards.e2e.test.ts": "TAKO_ELECTRON_E2E",
  "scripts/testing/electron-desktop-commands.e2e.test.ts": "TAKO_ELECTRON_E2E",
};

interface BrowserJob { name: string; strategy: { matrix: { include: { name: string }[] } }; steps: { run?: string }[] }

const { jobs } = parse(readFileSync(new URL("../../.github/workflows/main.yml", import.meta.url), "utf8")) as { jobs: Record<string, BrowserJob> };
const browserJobs = Object.values(jobs).filter(({ name }) => name === "browser (${{ matrix.name }})");
const names = browserJobs.flatMap(({ strategy }) => strategy.matrix.include.map(({ name }) => name));
const dealt = Promise.all(names.map(async (name) =>
  (await promisify(execFile)(process.execPath, ["--experimental-strip-types", "scripts/testing/browser-suites.ts", name], { cwd: ROOT })).stdout.split("\n").filter(Boolean)));

it("deals every browser file to exactly one of main's browser jobs", async () => {
  expect(names.toSorted()).toEqual(Object.keys(secondsHeld).toSorted());
  const files = (await dealt).flat();
  expect(files.toSorted()).toEqual([...new Set(files)].toSorted());
});

it("runs every test that opens a browser in one of main's browser jobs", async () => {
  const byThemselves = browserJobs.flatMap(({ steps }) => steps.flatMap(({ run }) => run?.match(/\S+\.e2e\.test\.ts/g) ?? []));
  const run = new Set([...(await dealt).flat(), ...byThemselves]);

  const inNoJob = endToEndTests().filter((file) => {
    const reached = filesReachedFrom(file, { stopAt: [SERVER_LAUNCHER] });
    return OPENS_A_BROWSER.some((opener) => reached.has(opener)) && !run.has(file);
  });
  expect(inNoJob, "These open a browser but no browser job of main.yml runs them. Turn each on with TAKO_UI_E2E (import UI_E2E_ENABLED from launched-ui.ts), or list its own switch in HAS_ANOTHER_SWITCH.")
    .toEqual(Object.keys(HAS_ANOTHER_SWITCH));
});
