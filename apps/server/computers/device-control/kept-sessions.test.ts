import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vite-plus/test";

import { keptSessions } from "./kept-sessions.ts";

it("removes what our own sessions left on disk and nothing of the person's agent-desktop", () => {
  const folder = mkdtempSync(join(tmpdir(), "kept-sessions-"));
  const session = (id: string, manifest?: object) => {
    mkdirSync(join(folder, id, "snapshots"), { recursive: true });
    if (manifest) writeFileSync(join(folder, id, "session.json"), JSON.stringify({ id, ...manifest }));
  };
  session("ours", { name: "tako-here" });
  session("ours-ended", { name: "tako-here", ended_at: 5 });
  session("other-server", { name: "tako-there" });
  session("person", { name: "taxes" });
  session("nameless", {});
  session("half-written");

  keptSessions("tako-here", folder).forgetAll();
  expect(readdirSync(folder).toSorted()).toEqual(["half-written", "nameless", "other-server", "person"]);

  keptSessions("tako-here", join(folder, "missing")).forgetAll();
});

it("finds them where a person's AGENT_DESKTOP_HOME puts them", () => {
  const home = mkdtempSync(join(tmpdir(), "program-home-"));
  const snapshot = join(home, "sessions", "ours", "snapshots", "s1");
  mkdirSync(snapshot, { recursive: true });
  writeFileSync(join(snapshot, "refmap.json"), JSON.stringify({ inner: { "@e4": { pid: 12, source_window_id: "w-34" } } }));
  vi.stubEnv("AGENT_DESKTOP_HOME", home);
  try { expect(keptSessions("tako-here").elementOf("ours", "@s1:e4")).toEqual({ pid: 12, source_window_id: "w-34" }); } finally { vi.unstubAllEnvs(); }
});
