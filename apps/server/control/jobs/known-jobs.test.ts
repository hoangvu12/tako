import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vite-plus/test";

import { createJobStore, type Way } from "./job-store.ts";
import { createKnownJobs } from "./known-jobs.ts";

const folder = mkdtempSync(join(tmpdir(), "tako-known-jobs-"));
afterAll(() => { rmSync(folder, { recursive: true, force: true }); });

it("names the computers a job worked on as they are called now, the one used last first, for the page and for the bot", () => {
  const names = new Map([["one", "Studio PC"], ["two", "Travel laptop"]]), store = createJobStore(() => folder), jobs = createKnownJobs(store, (id) => names.get(id));
  const way = (system: string, places: Array<[id: string, name: string, lastAt: number]>): Way =>
    ({ system, blanks: [], steps: [{ do: "open", shown: [] }], places: places.map(([computerId, computerName, lastAt]) => ({ computerId, computerName, system, wentThrough: 1, lastAt })) });
  store.save("bot", { id: "start-a-game", title: "Start a game", window: "Game house", learnedAt: 1, firstTookMs: 1, requests: [], ways: [way("win32", [["one", "Studio PC", 1], ["two", "Travel laptop", 2]]), way("darwin", [["gone", "Old desk", 1]])] });
  names.set("one", "Attic PC");

  expect(jobs.list("bot")[0]!.ways.map(({ workedOn }) => workedOn.map(({ computerId, computer }) => [computerId, computer]))).toEqual([[["two", "Travel laptop"], ["one", "Attic PC"]], [["gone", "Old desk"]]]);
  expect(jobs.promptList("bot")).toContain("Start a game (Game house; worked on Attic PC (Windows), Travel laptop (Windows), Old desk (macOS))");
});
