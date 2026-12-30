import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { LimitNotices, UNNAMED_STRETCH_MS } from "./limit-notices.ts";
import { UNNAMED_LIMIT_MS } from "./limit-resets.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function notices(now: { at: number }) {
  const dir = mkdtempSync(join(tmpdir(), "tako-limit-notices-"));
  dirs.push(dir);
  return { file: join(dir, "limit-notices.json"), make: () => new LimitNotices(join(dir, "limit-notices.json"), () => now.at) };
}

describe("one notice per bot for each stretch of a limit", () => {
  it("says it once while the limit lasts, again after it reset, and remembers it across a restart", () => {
    const now = { at: 1_000_000 };
    const { make } = notices(now);
    const ledger = make();
    const resetsAt = now.at + 60 * 60_000;
    expect(ledger.first("kai", "codex", resetsAt)).toBe(true);
    for (let turn = 0; turn < 5; turn += 1) expect(ledger.first("kai", "codex", resetsAt)).toBe(false);
    expect(ledger.first("rosa", "codex", resetsAt), "another bot hears it once too").toBe(true);
    expect(make().first("kai", "codex", resetsAt), "after a restart").toBe(false);
    now.at = resetsAt + 1;
    expect(ledger.first("kai", "codex", now.at + 60_000), "a new stretch").toBe(true);
  });

  it("keeps a limit that named no reset one stretch through the retry after its hour, and ends it when the engine works", () => {
    const now = { at: 5_000_000 };
    const ledger = notices(now).make();
    expect(ledger.first("kai", "codex")).toBe(true);
    now.at += UNNAMED_LIMIT_MS + 60_000;
    expect(ledger.first("kai", "codex"), "the hourly retry, refused again").toBe(false);
    now.at += UNNAMED_LIMIT_MS + 60_000;
    expect(ledger.first("kai", "codex"), "still refusing: the same stretch").toBe(false);
    ledger.ended("kai", "codex");
    expect(ledger.first("kai", "codex")).toBe(true);
    now.at += UNNAMED_STRETCH_MS + 1;
    expect(ledger.first("kai", "codex"), "no refusal for the whole stretch: a new one").toBe(true);
  });
});

