import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { cleanProbe } from "./routine-quiet.ts";
import { localIso } from "./local-time.ts";
import { saveScriptOutput, SAVED_MAX_BYTES } from "./routine-save.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const tempDir = () => { const dir = mkdtempSync(join(tmpdir(), "tako-save-")); dirs.push(dir); return dir; };

describe("a script check's save_to", () => {
  it("is a plain path inside the bot's folder, never its memory, personality or skills", () => {
    expect(cleanProbe({ kind: "script", url: "", code: "return 1;", saveTo: "./reports/prices.md", saveMode: "append" })).toMatchObject({ saveTo: "reports/prices.md", saveMode: "append" });
    for (const bad of ["../out.md", "/etc/x", "a/../../b", ".jobs/x", "MEMORY.md", "memory/notes.md", "SOUL.md", "skills/x/SKILL.md", "a//b", "c:\\x"]) {
      expect(() => cleanProbe({ kind: "script", url: "", code: "return 1;", saveTo: bad })).toThrow(/save_to/);
    }
    expect(() => cleanProbe({ kind: "page", url: "https://example.com", saveTo: "a.md" })).toThrow(/only a script can/);
    expect(() => cleanProbe({ kind: "script", url: "", code: "return 1;", saveMode: "append" })).toThrow(/only with save_to/);
  });

  it("replaces the file with each output; one that is empty changes nothing", () => {
    const workspace = tempDir();
    expect(saveScriptOutput(workspace, "reports/p.md", "price 4")).toBeNull();
    expect(saveScriptOutput(workspace, "reports/p.md", "price 5")).toBeNull();
    expect(readFileSync(join(workspace, "reports/p.md"), "utf8")).toBe("price 5\n");
    expect(saveScriptOutput(workspace, "reports/p.md", "")).toBeNull();
    expect(readFileSync(join(workspace, "reports/p.md"), "utf8")).toBe("price 5\n");
  });

  it("appends with a time line and keeps the newest megabyte", () => {
    const workspace = tempDir();
    saveScriptOutput(workspace, "log.md", "one", "append", Date.UTC(2026, 10, 25));
    saveScriptOutput(workspace, "log.md", "two", "append", Date.UTC(2026, 10, 26));
    expect(readFileSync(join(workspace, "log.md"), "utf8")).toBe(`## ${localIso(Date.UTC(2026, 10, 25))}\none\n## ${localIso(Date.UTC(2026, 10, 26))}\ntwo\n`);
    saveScriptOutput(workspace, "log.md", "x".repeat(SAVED_MAX_BYTES), "append");
    const kept = readFileSync(join(workspace, "log.md"), "utf8");
    expect(Buffer.byteLength(kept)).toBeLessThanOrEqual(SAVED_MAX_BYTES);
    expect(kept).not.toContain("one");
  });

  it("starts at a whole letter or emoji after the oldest part is cut off", () => {
    for (const [letter, bytes] of [["\u{1f331}", 4], ["\u00e9", 2]] as const) for (const before of ["", "x", "xx", "xxx"]) {
      const workspace = tempDir();
      saveScriptOutput(workspace, "log.md", letter.repeat(SAVED_MAX_BYTES / bytes) + before);
      const kept = readFileSync(join(workspace, "log.md"), "utf8");
      expect(kept.startsWith(letter)).toBe(true);
      expect(Buffer.byteLength(kept)).toBeGreaterThan(SAVED_MAX_BYTES - 4);
    }
  });

  it("never follows a link out of the bot's folder", () => {
    const workspace = tempDir(), outside = tempDir();
    mkdirSync(workspace, { recursive: true });
    symlinkSync(outside, join(workspace, "out"));
    expect(saveScriptOutput(workspace, "out/x.md", "secret")).toMatch(/outside/);
    expect(saveScriptOutput(workspace, "out/new/x.md", "secret")).toMatch(/outside/);
    expect(existsSync(join(outside, "new"))).toBe(false);
    writeFileSync(join(outside, "target.md"), "keep");
    symlinkSync(join(outside, "target.md"), join(workspace, "link.md"));
    expect(saveScriptOutput(workspace, "link.md", "overwrite")).toMatch(/plain file/);
    expect(readFileSync(join(outside, "target.md"), "utf8")).toBe("keep");
    expect(existsSync(join(outside, "x.md"))).toBe(false);
  });
});
