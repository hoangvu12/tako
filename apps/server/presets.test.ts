import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const FIXTURES = join(import.meta.dirname, "..", "..", "packages", "shared", "package-fixtures");
const fixture = (name: string): any => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));
let home: string;

async function installation() {
  home = mkdtempSync(join(tmpdir(), "tako-presets-"));
  vi.resetModules();
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  const { Store } = await import("./store.ts");
  const { RoutineManager } = await import("./routines.ts");
  const { createAppSkillsHost } = await import("./host/app-skills.ts");
  const list = await import("./app-skills/list.ts");
  const workspace = await import("./workspace.ts");
  const presets = await import("./presets.ts");
  const importer = await import("./package-import.ts");
  const { parsePackageDocument } = await import("../../packages/shared/package-format.ts");
  const store = new Store(() => ({ instanceId: "claude", model: "default-model" }));
  const routines = new RoutineManager({
    file: join(home, "routines.json"),
    botState: (id) => (store.bot(id) && !store.bot(id)!.hidden ? "ready" : "missing"),
    goalState: (botId) => (store.bot(botId) ? "ready" : "missing"),
    createTask: () => null,
    startTurn: async () => {},
  });
  const skills = createAppSkillsHost({ device: "laptop", store });
  const presetFile = join(home, "presets.json");
  const presetStore = presets.createPresetStore(presetFile);
  const mcp = { servers: {} as Record<string, unknown> };
  const deps = {
    store,
    routines,
    skills,
    memory: { writeIndex: workspace.writeMemoryFile, writeTopic: workspace.writeMemoryTopic },
    mcp: { servers: () => mcp.servers, persist: (next: Record<string, unknown>) => { mcp.servers = next; } },
    images: { save: () => "/api/attachments/fixture.png" },
    defaultSelection: () => ({ instanceId: "claude", model: "default-model" }),
    presets: presetStore,
  };
  const applyDeps = { store, skills: deps.skills, memory: deps.memory };
  return { store, list, skills, workspace, presets, importer, parsePackageDocument, presetStore, presetFile, deps, applyDeps };
}

afterEach(async () => {
  const { closeMessageDb } = await import("./message-db.ts");
  closeMessageDb();
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

describe("preset store", () => {
  it("keeps a damaged file beside the new one when the next import saves", async () => {
    const app = await installation();
    writeFileSync(app.presetFile, "{damaged");
    app.presetStore.register(app.parsePackageDocument(fixture("full-team.v2.json")), "one");
    expect(app.presetStore.list().length).toBeGreaterThan(0);
    const aside = readdirSync(home).filter((name) => name.startsWith("presets.json.unreadable-"));
    expect(aside.map((name) => readFileSync(join(home, name), "utf8"))).toEqual(["{damaged"]);
  });

  it("keeps a preset it cannot read in a copy when the next import saves the others", async () => {
    const app = await installation();
    const add = (name: string, installId: string) => app.presetStore.register(app.parsePackageDocument(fixture(name)), installId);
    add("full-team.v2.json", "one");
    const stored = JSON.parse(readFileSync(app.presetFile, "utf8"));
    stored.presets.push({ ...stored.presets[0], id: "from-a-newer-version", source: "somewhere-new" });
    const before = JSON.stringify(stored);
    writeFileSync(app.presetFile, before);
    const readable = app.presetStore.list().map((preset) => preset.id);
    app.presetStore.remove(add("library-only.v2.json", "two").added.map((preset) => preset.id));
    expect(app.presetStore.list().map((preset) => preset.id)).toEqual(readable);
    const aside = readdirSync(home).filter((name) => name.startsWith("presets.json.unreadable-"));
    expect(aside.map((name) => readFileSync(join(home, name), "utf8"))).toEqual([before]);
  });

  it("adds a team file's presets as file presets, once per identical file, and a failed import removes them again", async () => {
    const app = await installation();
    const document = app.parsePackageDocument(fixture("full-team.v2.json"));
    const first = app.importer.importPackageDocument(document, { mode: "add" }, app.deps);
    if (first.alreadyAdded) throw new Error("unexpected");
    expect(first.presets).toEqual([{ id: expect.any(String), key: "support", name: "Support agent" }]);
    expect(first.skipped).toEqual([]);
    const [row] = app.presetStore.list();
    expect(row).toMatchObject({ source: "file", installId: first.installId, packageId: "sales-desk", packageName: "Sales desk", release: "1.3.0", key: "support" });
    expect(row).not.toHaveProperty("publisher");
    const stored = JSON.parse(readFileSync(app.presetFile, "utf8"));
    expect(stored.content[first.installId!].skills.map((skill: { name: string }) => skill.name)).toEqual(["objection-handling"]);
    expect(stored.content[first.installId!].playbooks.map((playbook: { key: string }) => playbook.key)).toEqual(["qualify"]);

    const second = app.importer.importPackageDocument(document, { mode: "add" }, app.deps);
    if (second.alreadyAdded) throw new Error("unexpected");
    expect(second.presets).toEqual(first.presets);
    expect(app.presetStore.list()).toHaveLength(1);

    const changed = fixture("full-team.v2.json");
    changed.package.presets[0].bot.soul = "Be brief.\n";
    const third = app.importer.importPackageDocument(app.parsePackageDocument(changed), { mode: "add" }, app.deps);
    if (third.alreadyAdded) throw new Error("unexpected");
    expect(app.presetStore.list()).toHaveLength(2);

    const another = fixture("full-team.v2.json");
    another.package.presets[0].name = "Support agent (new)";
    const bots = app.store.bots.length;
    const lateFailure = { ...app.deps, broadcast: () => { throw new Error("window gone"); } };
    expect(() => app.importer.importPackageDocument(app.parsePackageDocument(another), { mode: "add" }, lateFailure)).toThrow("window gone");
    expect(app.presetStore.list()).toHaveLength(2);
    expect(app.store.bots).toHaveLength(bots);
  });

  it("stores a library file's presets and offers its skills, and refuses a file with nothing to add", async () => {
    const app = await installation();
    const result = app.importer.importPackageDocument(app.parsePackageDocument(fixture("library-only.v2.json")), { mode: "add" }, app.deps);
    if (result.alreadyAdded) throw new Error("unexpected");
    expect(result).toMatchObject({ name: "Sales skills", section: "", bots: [], routines: [], offeredSkills: ["objection-handling", "follow-up"], connections: [], brief: false, notes: 0 });
    expect(result.presets).toEqual([{ id: expect.any(String), key: "support", name: "Support agent" }]);
    expect(app.store.bots).toEqual([]);
    expect(app.store.sections).toEqual([]);

    const skillsOnly = fixture("library-only.v2.json");
    delete skillsOnly.package.presets;
    expect(() => app.importer.importPackageDocument(app.parsePackageDocument(skillsOnly), { mode: "add" }, app.deps))
      .toThrow(app.importer.NO_PRESETS_MESSAGE);
    expect(app.presetStore.list()).toHaveLength(1);
  });

  it("offers the newest preset first and never lists a tampered row", async () => {
    const app = await installation();
    app.importer.importPackageDocument(app.parsePackageDocument(fixture("library-only.v2.json")), { mode: "add" }, app.deps);
    app.importer.importPackageDocument(app.parsePackageDocument(fixture("full-team.v2.json")), { mode: "add" }, app.deps);
    const stored = JSON.parse(readFileSync(app.presetFile, "utf8"));
    stored.presets.forEach((row: { addedAt: number }, index: number) => { row.addedAt = index; });
    writeFileSync(app.presetFile, JSON.stringify(stored));
    const listed = app.presets.listBotPresets(app.presetStore);
    expect(listed.map((preset) => [preset.source, preset.packageName, preset.skillsEnabled])).toEqual([
      ["file", "Sales desk", false],
      ["file", "Sales skills", false],
    ]);
    expect(listed[1]).toMatchObject({ packageName: "Sales skills", release: "2.0.1", bot: { name: "Sky", title: "Support", appearance: { color: "blue" } },
      skills: [{ name: "objection-handling", description: "Answer common objections." }], playbooks: [], notes: [] });

    Object.assign(stored.presets[0].bot, { approvalMode: "full", modelSelection: { instanceId: "x", model: "y" }, cwd: "/", computer: "off" });
    stored.presets[1].seed = { memory: { "memory/log/2026-09-24.md": "chat" } };
    writeFileSync(app.presetFile, JSON.stringify(stored));
    const after = app.presets.listBotPresets(app.presetStore);
    expect(after).toHaveLength(1);
    expect(JSON.stringify(after)).not.toMatch(/approvalMode|modelSelection|cwd|computer/);
    expect(app.presetStore.resolve(stored.presets[1].id)).toBeNull();
  });
});

describe("creating a bot from a preset", () => {
  it("adds a file preset's skills switched off, its playbooks and starter notes, and stamps where it came from", async () => {
    const app = await installation();
    const input = fixture("full-team.v2.json");
    input.package.presets[0].seed = { memory: { "MEMORY.md": "- Greets by name.\n", "memory/tone.md": "Warm.\n" } };
    const imported = app.importer.importPackageDocument(app.parsePackageDocument(input), { mode: "add" }, app.deps);
    if (imported.alreadyAdded) throw new Error("unexpected");
    const resolved = app.presetStore.resolve(imported.presets![0]!.id)!;
    const bot = app.store.createBot({ name: "Sky", modelSelection: { instanceId: "claude", model: "default-model" } });
    expect(app.presets.applyPresetToBot(bot, resolved, app.applyDeps)).toEqual({ skills: ["objection-handling"], notes: 2 });
    expect(app.skills.everySkill(bot).filter((skill) => skill.name === "objection-handling")).toEqual([expect.objectContaining({ enabled: false, source: "package:sales-desk" })]);
    expect(app.list.appSkill("objection-handling")).not.toHaveProperty("package");
    expect(app.workspace.readMemoryFile(bot.id).text).toBe("- Greets by name.\n");
    expect(app.workspace.readMemoryTopic(bot.id, "tone.md")).toBe("Warm.\n");
    const record = app.store.bot(bot.id)!;
    expect(record.playbooks).toEqual([expect.objectContaining({ key: "qualify", name: "Qualify a lead" })]);
    expect(record.installedPackage).toEqual({ id: "sales-desk", name: "Sales desk", release: "1.3.0", requiredApps: [], source: "file",
      installId: imported.installId, presetKey: "support" });
    expect(record.modelSelection).toEqual({ instanceId: "claude", model: "default-model" });
    for (const field of ["approvalMode", "autoApprove", "computer", "cwd", "composio", "mcpServers", "browser"] as const) {
      expect(record).not.toHaveProperty(field);
    }
  });
});
