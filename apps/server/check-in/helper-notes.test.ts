import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { createHelperNotes, noteOf } from "./helper-notes.ts";

const DAY = 24 * 60 * 60_000, NOW = Date.parse("2027-01-20T08:00:00Z");
let folder: string;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "helper-notes-")); });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("keeps the notes of the last 14 days, newest first, each with its report or why it stayed quiet", () => {
  const notes = createHelperNotes(join(folder, "notes.json"));
  const looked = (at: number, end: { report: string } | { quietBecause: string }) => notes.add(noteOf({ at }, { asked: ["What changed?"], found: [], note: { found: "f", checked: "c", goOn: "" }, ...end }, false));
  looked(NOW - 15 * DAY, { report: "Too old" });
  looked(NOW - 14 * DAY, { report: "Just in time" });
  looked(NOW, { quietBecause: "Nothing new" });
  expect(notes.newestFirst()).toEqual([
    { at: NOW, found: "f", checked: "c", goOn: "", quietBecause: "Nothing new" },
    { at: NOW - 14 * DAY, found: "f", checked: "c", goOn: "", report: "Just in time" },
  ]);
});
