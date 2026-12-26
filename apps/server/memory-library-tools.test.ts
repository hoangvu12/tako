import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import { approvedSince, botScope, factsIn, heldFacts, ledgerSince, userScope } from "./memory-library.ts";
import { memoryProjection, memoryRecall, memoryUpdate, type MemoryTurn } from "./memory-library-tools.ts";
import { closeMessageDb } from "./message-db.ts";

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
});

const direct: MemoryTurn = {
  scope: botScope("scout"), shared: userScope("owner"), writer: { id: "scout", name: "Scout" },
  trust: { from: "person" }, personMessageId: "m1", profileWrites: true,
};
const quill: MemoryTurn = { ...direct, scope: botScope("quill"), writer: { id: "quill", name: "Quill" } };
const person = (name: string) => ({ kind: "person", name });

describe("memory_update", () => {
  it("replaces a changed fact in one step, and saves nothing when the old words match no line", () => {
    const meta = person("Mira Rao");
    memoryUpdate(direct, { action: "write", type: "world", fact: "Mira Rao is the owner's editor", meta });
    const change = { action: "write", type: "world", fact: "Mira Rao became publisher on June 8 after serving as editor", meta };
    expect(memoryUpdate(direct, { ...change, replaces: "Mira Rao edits for the owner" })).toMatchObject({ ok: false, error: expect.stringContaining("recall_memory") });
    expect(factsIn([direct.scope]).map((fact) => fact.text)).toEqual(["Mira Rao is the owner's editor"]);
    expect(memoryUpdate(direct, { ...change, replaces: "Mira Rao is the owner's editor" })).toEqual({ ok: true, status: "saved", path: "/bot/person/mira-rao" });
    expect(factsIn([direct.scope]).map((fact) => fact.text)).toEqual([change.fact]);
  });

  it("forgets a line only by its exact words", () => {
    const meta = person("Mira Rao");
    memoryUpdate(direct, { action: "write", type: "world", fact: "Mira Rao is the owner's editor", meta });
    expect(memoryUpdate(direct, { action: "forget", type: "world", fact: "Mira Rao is the owners editor", meta })).toMatchObject({ ok: false });
    expect(memoryUpdate(direct, { action: "forget", type: "world", fact: "Mira Rao is the owner's editor", meta })).toEqual({ ok: true, status: "forgotten", path: "/bot/person/mira-rao" });
    expect(factsIn([direct.scope])).toEqual([]);
  });

  it("lets the assistant the person tells replace a shared line another one saved, and no turn that read from outside", () => {
    memoryUpdate(quill, { action: "write", type: "user_profile", fact: "Lives in Lisbon" });
    const moved = { action: "write", type: "user_profile", fact: "Lives in Porto since May, before that in Lisbon", replaces: "Lives in Lisbon" };
    const shared = () => factsIn([direct.shared]).map((fact) => [fact.writerName, fact.text]);
    const outside: MemoryTurn = { ...direct, trust: { from: "outside", source: "web", personSaid: ["I live in Porto since May, before that in Lisbon"] } };
    expect(memoryUpdate(outside, moved)).toMatchObject({ ok: false });
    expect(memoryUpdate({ ...direct, profileWrites: false }, moved)).toMatchObject({ ok: false });
    expect(shared()).toEqual([["Quill", "Lives in Lisbon"]]);

    expect(memoryUpdate(direct, moved)).toMatchObject({ ok: true, status: "saved" });
    expect(shared()).toEqual([["Scout", moved.fact]]);
    expect(ledgerSince(direct.shared).map((entry) => [entry.op, entry.fact.text, entry.fact.writer])).toEqual([
      ["write", "Lives in Lisbon", "quill"], ["forget", "Lives in Lisbon", "quill"], ["write", moved.fact, "scout"],
    ]);
  });

  it("refuses a world fact that doesn't name its subject, and a contact detail that belongs in the Vault", () => {
    expect(memoryUpdate(direct, { action: "write", type: "world", fact: "She is the editor", meta: person("Mira Rao") })).toMatchObject({ ok: false });
    expect(memoryUpdate(direct, { action: "write", type: "world", fact: "Mira Rao's email is mira@example.com", meta: person("Mira Rao") })).toMatchObject({ ok: false, error: expect.stringContaining("vault_contact") });
    expect(memoryRecall(direct, { query: "Mira" }).text).toContain("Nothing in memory matches");
  });

  it("keeps the old notes read-only", () => {
    expect(memoryUpdate(direct, { action: "write", type: "journal", fact: "x" })).toMatchObject({ ok: false });
  });

  it("changes nothing from a worker that only reads memory", () => {
    const worker = { ...direct, readOnlyBecause: "a task worker reads memory but can't change it." };
    expect(memoryUpdate(worker, { action: "write", type: "workstream", fact: "Atlas ships in March", meta: { name: "Atlas" } })).toEqual({ ok: false, error: worker.readOnlyBecause });
    expect(memoryRecall(direct, { query: "Atlas" }).text).toContain("Nothing in memory matches");
  });

  it("lets only a direct conversation add to the shared profile, and each assistant forget only its own lines", () => {
    const automated = { ...direct, profileWrites: false };
    expect(memoryUpdate(automated, { action: "write", type: "user_profile", fact: "Lives in Lisbon" })).toMatchObject({ ok: false });
    expect(memoryUpdate(quill, { action: "write", type: "user_profile", fact: "Lives in Lisbon" })).toMatchObject({ ok: true, status: "saved" });
    expect(memoryRecall(direct, { query: "Lisbon" }).text).toContain("saved by Quill] Lives in Lisbon");
    expect(memoryUpdate(direct, { action: "forget", type: "user_profile", fact: "Lives in Lisbon" })).toMatchObject({ ok: false, error: expect.stringContaining("Quill saved that line") });
  });

  it("sets a standing rule only from the person's own message", () => {
    const rule = { action: "write", type: "behavior", fact: "Write prices in euros" };
    expect(memoryUpdate({ ...direct, personMessageId: undefined }, rule)).toMatchObject({ ok: false });
    expect(memoryUpdate(direct, rule)).toMatchObject({ ok: true, status: "saved" });
    expect(memoryProjection(direct, { tools: true })).toContain("- Write prices in euros");
  });

  it("asks before saving what a turn that read outside content says, unless the person said it", () => {
    const outside: MemoryTurn = { ...direct, trust: { from: "outside", source: "web", personSaid: ["my dentist is Sally Kim"] } };
    expect(memoryUpdate(outside, { action: "write", type: "world", fact: "Sally Kim moved her practice to Porto", meta: person("Sally Kim") })).toMatchObject({ ok: true, status: "unconfirmed" });
    expect(memoryRecall(direct, { query: "Porto" }).text).toContain("Nothing in memory matches");
    expect(factsIn([direct.scope], ["quarantine"]).map((fact) => fact.text)).toEqual(["Sally Kim moved her practice to Porto"]);
    memoryUpdate(direct, { action: "write", type: "world", fact: "Sally Kim is the owner's dentist", meta: person("Sally Kim") });
    expect(memoryUpdate(outside, { action: "forget", type: "world", fact: "Sally Kim is the owner's dentist", meta: person("Sally Kim") })).toMatchObject({ ok: false });
    expect(memoryRecall(direct, { path: "/bot/person/sally-kim" }).text).toContain("Sally Kim is the owner's dentist");
  });

  it("clears a held fact when the person answers the bot's question in chat: saved on a yes, gone on a no", () => {
    const outside: MemoryTurn = { ...direct, trust: { from: "outside", source: "other-bot" } };
    const porto = { type: "world", fact: "Sally Kim moved her practice to Porto", meta: person("Sally Kim") };
    const lisbon = { type: "world", fact: "Sally Kim opens a second practice in Lisbon", meta: person("Sally Kim") };
    memoryUpdate(outside, { action: "write", ...porto });
    memoryUpdate(outside, { action: "write", ...lisbon });
    expect(heldFacts([direct.scope]).map(({ fact, source }) => [fact.text, source])).toEqual(expect.arrayContaining([[porto.fact, "other-bot"], [lisbon.fact, "other-bot"]]));

    const asked = Date.now();
    expect(memoryUpdate(direct, { action: "write", ...porto })).toMatchObject({ ok: true, status: "saved" });
    expect(heldFacts([direct.scope]).map(({ fact }) => fact.text)).toEqual([lisbon.fact]);
    expect(approvedSince([direct.scope], asked).map(({ fact }) => fact.text)).toEqual([porto.fact]);
    expect(memoryRecall(direct, { query: "Porto" }).text).toContain(porto.fact);

    expect(memoryUpdate(outside, { action: "forget", ...lisbon })).toMatchObject({ ok: false });
    expect(memoryUpdate(direct, { action: "forget", ...lisbon })).toMatchObject({ ok: true, status: "forgotten" });
    expect(heldFacts([direct.scope])).toEqual([]);
    expect(memoryRecall(direct, { query: "Lisbon" }).text).toContain("Nothing in memory matches");
  });
});

describe("memoryProjection", () => {
  it("shows a bot's own notes only to that bot, and the shared profile to every bot with who saved it", () => {
    memoryUpdate(direct, { action: "write", type: "workstream", fact: "Atlas ships in March", meta: { name: "Atlas" } });
    memoryUpdate(direct, { action: "write", type: "user_profile", fact: "Time zone is Europe/Lisbon" });
    const theirs = memoryProjection(quill, { tools: true });
    expect(theirs).toContain("Time zone is Europe/Lisbon");
    expect(theirs).toContain("Scout");
    expect(theirs).not.toContain("Atlas ships in March");
    expect(memoryProjection(direct, { tools: true })).toContain("/bot/workstream/atlas · Atlas ships in March");
  });

  it("changes as soon as a fact is forgotten", () => {
    const meta = { name: "Atlas" };
    memoryUpdate(direct, { action: "write", type: "workstream", fact: "Atlas ships in March", meta });
    const before = memoryProjection(direct, { tools: true });
    memoryUpdate(direct, { action: "forget", type: "workstream", fact: "Atlas ships in March", meta });
    const after = memoryProjection(direct, { tools: true });
    expect(memoryProjection(direct, { tools: true })).toBe(after);
    expect(before).toContain("Atlas ships in March");
    expect(after).not.toContain("Atlas ships in March");
  });

  it("tells a turn without memory tools that it has none", () => {
    expect(memoryProjection(direct, { tools: false })).toContain("no memory tools");
    expect(memoryProjection(direct, { tools: false })).not.toContain("memory_update");
  });
});
