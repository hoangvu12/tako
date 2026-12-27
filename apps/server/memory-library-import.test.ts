import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import { keepImported } from "./import-distill.ts";
import { factIdentity, parseMemoryEntries } from "./memory-entries.ts";
import { applyLibraryImport, applyProfileImport, backupSealer, importLegacyMemory, importMemoryText, planLibraryImport, planProfileImport } from "./memory-library-import.ts";
import { botScope, factsIn, libraryGeneration, recallFacts, setGeneration, userScope } from "./memory-library.ts";
import { closeMessageDb, memoryStoreDb } from "./message-db.ts";
import { readMemoryTopic, workspaceDir, writeMemoryFile, writeMemoryLog, writeMemoryTopic, WORKSPACES_DIR } from "./workspace.ts";

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  rmSync(WORKSPACES_DIR, { recursive: true, force: true });
});

const RULE = "- 2026-05-01 · Standing rule from the person: Keep replies under five lines";
const MEMORY = [
  "# Memory",
  "",
  "Prefers metric units",
  "- 2026-01-05 · ~~Lives in Lisbon~~ · superseded 2026-06-10",
  "- 2026-06-10 · Lives in Porto",
  "- 2026-09-20 · Staying in Goa · until 2026-09-25",
  "- 2026-10-01 · Sister's email is asha@example.com",
  RULE,
  "",
].join("\n");

function seed(layer: string): void {
  writeMemoryFile(layer, MEMORY);
  memoryStoreDb().prepare("INSERT INTO standing_rules (owner, ident, message_id, created_at) VALUES (?, ?, 'msg-1', ?)")
    .run(layer, factIdentity(parseMemoryEntries(RULE)[0]!.body), Date.now());
  writeMemoryTopic(layer, "trips.md", "---\ntitle: Trips\n---\n- 2026-04-02 · Kyoto in April 2026 with Sam\n");
  writeMemoryTopic(layer, "archive.md", "- 2026-01-01 · Old gym day was Monday · moved 2026-05-01\n");
  writeMemoryTopic(layer, "unverified.md", "- 2026-11-01 · from a page, unverified · The owner likes jazz\n");
  writeMemoryLog(layer, "2026-11-02.md", "- 09:30 · Deployed the site\n");
}

const deps = () => ({ dataDir: DATA_DIR, sealer: backupSealer(DATA_DIR) });

it("accounts for every legacy line, keeps rules as standing rules, quarantines contact details and seals the originals away", () => {
  seed("scout");
  const plan = planLibraryImport("scout", "2026-12-19");
  const applied = applyLibraryImport(plan, deps());
  expect(applied.ok).toBe(true);
  if (!applied.ok) return;
  const { report } = applied;
  expect(report.mapped + report.history + report.quarantined + report.duplicates + report.skipped).toBe(report.inputs);
  expect(report).toMatchObject({ inputs: 10, history: 2, quarantined: 2 });

  const scope = botScope("scout");
  expect(libraryGeneration(scope)).toBe("library");
  const live = factsIn([scope]);
  expect(live.filter((fact) => fact.type === "behavior").map((fact) => fact.text)).toEqual(["Keep replies under five lines"]);
  expect(live.map((fact) => fact.text)).toContain("Lives in Porto");
  expect(live.map((fact) => fact.text)).not.toContain("Sister's email is asha@example.com");
  expect(factsIn([scope], ["quarantine"]).map((fact) => fact.text)).toEqual(expect.arrayContaining(["Sister's email is asha@example.com", "The owner likes jazz"]));
  const trips = recallFacts([scope], { query: "kyoto" });
  expect("facts" in trips && trips.facts.map((fact) => fact.path)).toEqual(["/bot/profile/trips"]);
  const journal = recallFacts([scope], { query: "deployed site", within: "journal" });
  expect("facts" in journal && journal.facts.length).toBe(1);

  expect(existsSync(join(workspaceDir("scout"), "MEMORY.md"))).toBe(false);
  expect(existsSync(join(workspaceDir("scout"), "memory", "trips.md"))).toBe(false);
  expect(readFileSync(report.backup!).includes(Buffer.from("Porto"))).toBe(false);
});

it("refuses to import the same memory twice", () => {
  seed("scout");
  expect(applyLibraryImport(planLibraryImport("scout", "2026-12-19"), deps()).ok).toBe(true);
  expect(applyLibraryImport(planLibraryImport("scout", "2026-12-19"), deps())).toEqual({ ok: false, error: "This memory was imported already." });
});

it("brings a bot that was put back on its old files in again at start, with every line and its old date", () => {
  const scope = botScope("scout");
  setGeneration(scope, "legacy", { rolledBack: true, at: Date.UTC(2026, 11, 20) });
  writeMemoryFile("scout", "# Memory\n\n- 2026-06-10 \u00b7 Lives in Porto\n- 2026-08-02 \u00b7 Plays the cello\n");
  writeMemoryTopic("scout", "trips.md", "---\ntitle: Trips\n---\n- 2026-04-02 \u00b7 Kyoto in April 2026 with Sam\n");

  expect(importLegacyMemory({ dataDir: DATA_DIR, layers: ["scout"], today: "2026-12-27", profile: null })).toMatchObject({ layers: 1, failed: [] });
  expect(factsIn([scope]).map((fact) => [fact.text, new Date(fact.learnedAt).toISOString().slice(0, 10)]).sort()).toEqual([
    ["Kyoto in April 2026 with Sam", "2026-04-02"], ["Lives in Porto", "2026-06-10"], ["Plays the cello", "2026-08-02"],
  ]);
  expect(libraryGeneration(scope)).toBe("library");
});

const clock = (at: number) => { const d = new Date(at); const two = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };

it("keeps a journal line that says the same on two days as two memories, each on its own day and hour", () => {
  writeMemoryLog("scout", "2026-11-01.md", "- 09:30 \u00b7 Deployed the site\n");
  writeMemoryLog("scout", "2026-11-02.md", "- 23:40 \u00b7 Deployed the site\n- 23:55 \u00b7 Deployed the site\n");

  expect(importLegacyMemory({ dataDir: DATA_DIR, layers: ["scout"], today: "2026-12-27", profile: null })).toMatchObject({ layers: 1, failed: [] });
  expect(factsIn([botScope("scout")]).map((fact) => [fact.text, clock(fact.learnedAt)]).sort()).toEqual([
    ["Deployed the site", "2026-11-01 09:30"], ["Deployed the site", "2026-11-02 23:40"], ["Deployed the site", "2026-11-02 23:55"],
  ]);
});

it("leaves an old file where it is when it holds a line the move did not take in, and takes the other files away", () => {
  const folder = join(workspaceDir("scout"), "memory");
  writeMemoryFile("scout", "# Memory\n\n- 2026-06-10 \u00b7 Lives in Porto\n");
  writeMemoryLog("scout", "2026-11-02.md", "- 09:30 \u00b7 Deployed the site\n");
  mkdirSync(join(folder, "clients"), { recursive: true });
  writeFileSync(join(folder, "clients", "acme.md"), "Acme pays on the 5th.\n");
  writeFileSync(join(folder, "log", "calls.md"), "- Called the bank\n");

  expect(importLegacyMemory({ dataDir: DATA_DIR, layers: ["scout"], today: "2026-12-27", profile: null })).toMatchObject({ layers: 1, failed: [] });
  expect(factsIn([botScope("scout")]).map((fact) => fact.text).sort()).toEqual(["Deployed the site", "Lives in Porto"]);
  expect(readFileSync(join(folder, "clients", "acme.md"), "utf8")).toBe("Acme pays on the 5th.\n");
  expect(readFileSync(join(folder, "log", "calls.md"), "utf8")).toBe("- Called the bank\n");
  expect([existsSync(join(workspaceDir("scout"), "MEMORY.md")), existsSync(join(folder, "log", "2026-11-02.md"))]).toEqual([false, false]);
});

it("takes in a line that starts with # and is no heading, from the daily log, the main file and a topic file", () => {
  writeMemoryFile("scout", "# Memory\n\n#invoice for Harrow Studio is unpaid\n");
  writeMemoryLog("scout", "2026-11-02.md", "## 2026-11-02\n#standup moved to Tuesdays\n");
  writeFileSync(join(workspaceDir("scout"), "memory", "clients.md"), "# Clients\n\n#acme pays on the 5th\n");

  expect(importLegacyMemory({ dataDir: DATA_DIR, layers: ["scout"], today: "2026-12-27", profile: null })).toMatchObject({ layers: 1, failed: [] });
  expect(factsIn([botScope("scout")]).map((fact) => fact.text).sort()).toEqual(["#acme pays on the 5th", "#invoice for Harrow Studio is unpaid", "#standup moved to Tuesdays"]);
});

it("moves learned About me lines into the shared profile with their writer, leaving the person's own lines", () => {
  let aboutMe = "My name is Priya.\n- 2026-02-01 · learned by Scout · Plays the cello\n- 2026-03-01 · learned by Quill · Works night shifts";
  const store = { read: () => aboutMe, write: (text: string) => { aboutMe = text; } };
  const plan = planProfileImport("about", aboutMe, (name) => (name === "Scout" ? "scout" : undefined));
  expect(applyProfileImport(plan, store, deps()).ok).toBe(true);
  expect(aboutMe).toBe("My name is Priya.");
  expect(factsIn([userScope("about")]).map((fact) => [fact.text, fact.writerName])).toEqual([["Plays the cello", "Scout"], ["Works night shifts", "Quill"]]);
});

it("holds notes brought over from another assistant for review instead of loading them, and saves them once", () => {
  keepImported("scout", "ChatGPT", ["- Runs a bakery in Porto\n- Has two cats"]);
  keepImported("scout", "ChatGPT", ["- Runs a bakery in Porto"]);
  expect(factsIn([botScope("scout")])).toEqual([]);
  expect(factsIn([botScope("scout")], ["quarantine"]).map((fact) => fact.text).sort()).toEqual([expect.stringContaining("Has two cats"), expect.stringContaining("Runs a bakery in Porto")]);
});

it("keeps every line of a topic note given as plain prose, with or without a title", () => {
  importMemoryText("quill", "memory/tone.md", "Warm.\n", "2026-06-01");
  importMemoryText("quill", "memory/clients.md", "# Clients\n\nAcme pays on the 5th.\n", "2026-06-01");
  expect(factsIn([botScope("quill")]).map((fact) => fact.text).sort()).toEqual(["Acme pays on the 5th.", "Warm."]);
});

it("leaves what the person wants to hear about, and their promises, in the files the app reads them from", () => {
  const kept = { "proactive.md": "## Tell me about\n- Flight delays\n", "commitments.md": "## Open\n- Send Asha the deck\n" };
  for (const [topic, text] of Object.entries(kept)) writeMemoryTopic("scout", topic, text);
  writeMemoryTopic("scout", "trips.md", "- 2026-04-02 · Kyoto with Sam\n");
  importLegacyMemory({ dataDir: DATA_DIR, layers: ["scout"], today: "2026-12-19", profile: null });
  for (const [topic, text] of Object.entries(kept)) expect(readMemoryTopic("scout", topic)).toBe(text);
  expect(factsIn([botScope("scout")]).map((fact) => fact.text)).toEqual(["Kyoto with Sam"]);
});

it("masks a key in the title of imported notes", () => {
  const key = `sk-ant-api03-${"a1B2".repeat(12)}`;
  importMemoryText("quill", "memory/setup.md", `---\ntitle: Staging ${key}\n---\nDeploys on Fridays\n`, "2026-06-01");
  const [fact] = factsIn([botScope("quill")], ["live", "quarantine"]);
  expect(fact!.name).toContain("Staging");
  expect(JSON.stringify(fact)).not.toContain(key);
});

it("masks a key inside imported notes", () => {
  const key = `sk-ant-api03-${"a1B2".repeat(12)}`;
  importMemoryText("quill", "memory/setup.md", `The staging key is ${key}\n`, "2026-06-01");
  const [fact] = factsIn([botScope("quill")], ["live", "quarantine"]);
  expect(fact!.text).toContain("The staging key is");
  expect(fact!.text).not.toContain(key);
});
