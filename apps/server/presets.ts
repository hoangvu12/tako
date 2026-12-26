// A preset is an allowlist (persona, looks, playbooks, skills, notes): nothing it says can widen what a bot may do.
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import { readFileIfPresent, writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";
import type { AppSkillsHost } from "./host/app-skills.ts";
import type { BotRecord, Store } from "./store.ts";
import type { InstalledPackageMetadata } from "../../packages/shared/wire.ts";
import {
  canonicalJson,
  PACKAGE_FORMAT,
  PACKAGE_VERSION,
  parsePackageDocument,
  type PackageDocument,
  type PackagePlaybook,
  type PackagePreset,
  type PackageSkill,
} from "../../packages/shared/package-format.ts";

const PRESETS_FILE = join(DATA_DIR, "org-library", "presets.json");

const MAX_STORED_PRESETS = 200;
export const PRESET_UNAVAILABLE_MESSAGE = "That preset is no longer available. Choose another starting role.";

const text = (max: number) => z.string().max(max);
const storedPresetSchema = z.object({
  id: z.string().regex(/^[\w-]{1,64}$/),
  source: z.literal("file"),
  installId: text(100).min(1),
  packageId: text(80).min(1),
  packageName: text(100).min(1),
  release: text(30).min(1),
  key: text(64).min(1),
  name: text(100).min(1),
  description: text(300).optional(),
  // Checked field by field through the package parser on every use.
  bot: z.record(z.string(), z.unknown()),
  playbooks: z.array(z.string()).optional(),
  skills: z.array(z.string()).optional(),
  seed: z.object({ memory: z.record(z.string(), z.string()) }).optional(),
  addedAt: z.number(),
});
export type StoredPreset = z.output<typeof storedPresetSchema>;

interface InstallContent { skills: PackageSkill[]; playbooks: PackagePlaybook[] }
interface PresetFile { version: 1; presets: StoredPreset[]; content: Record<string, InstallContent>; someUnreadable?: boolean }

const fileSchema = z.object({
  version: z.literal(1),
  presets: z.array(z.unknown()),
  content: z.record(z.string(), z.object({ skills: z.array(z.unknown()), playbooks: z.array(z.unknown()) })).optional(),
});

export function storedPresetObject(row: StoredPreset): PackagePreset {
  return {
    key: row.key,
    name: row.name,
    ...(row.description !== undefined ? { description: row.description } : {}),
    bot: row.bot as PackagePreset["bot"],
    ...(row.playbooks ? { playbooks: row.playbooks } : {}),
    ...(row.skills ? { skills: row.skills } : {}),
    ...(row.seed ? { seed: row.seed } : {}),
  };
}

/** Re-validated by the package parser, so a hand-edited presets.json still says only what a file may. */
export interface ResolvedPreset {
  row: StoredPreset;
  preset: PackagePreset;
  skills: PackageSkill[];
  playbooks: PackagePlaybook[];
}

function resolveRow(row: StoredPreset, content: InstallContent | undefined): ResolvedPreset | null {
  const { skills, playbooks } = usedContent(row, content);
  let document: PackageDocument;
  try {
    document = parsePackageDocument({
      format: PACKAGE_FORMAT,
      version: PACKAGE_VERSION,
      package: {
        id: row.packageId,
        release: row.release,
        name: row.packageName,
        tagline: row.packageName,
        summary: row.packageName,
        category: "Presets",
        author: { name: row.packageName },
        license: "Unspecified",
        outcomes: [row.name],
        setupMinutes: 1,
        requirements: { apps: [], capabilities: [] },
        presets: [storedPresetObject(row)],
        ...(skills.length ? { skills: { version: 1, entries: skills } } : {}),
        ...(playbooks.length ? { playbooks } : {}),
      },
    });
  } catch {
    return null;
  }
  const pkg = document.package;
  return { row, preset: pkg.presets![0]!, skills: pkg.skills?.entries ?? [], playbooks: pkg.playbooks ?? [] };
}

export interface PresetRegistry {
  register(document: PackageDocument, installId: string): {
    added: Array<{ id: string; key: string; name: string }>;
    existing: Array<{ id: string; key: string; name: string }>;
    skipped: Array<{ part: string; reason: "too_many_presets" }>;
  };
  remove(ids: readonly string[]): void;
}

export interface PresetStore extends PresetRegistry {
  list(): StoredPreset[];
  resolve(id: string): ResolvedPreset | null;
  removeFilePreset(id: string): "removed" | "not_found";
}

export function createPresetStore(file: string = PRESETS_FILE): PresetStore {
  const unreadableCopy = () => `${file}.unreadable-${Date.now()}`;
  const load = (): PresetFile => {
    const empty: PresetFile = { version: 1, presets: [], content: Object.create(null) };
    const text = readFileIfPresent(file)?.toString("utf8");
    if (text === undefined) return empty;
    try {
      const parsed = fileSchema.parse(JSON.parse(text));
      const presets = parsed.presets.flatMap((value) => {
        const row = storedPresetSchema.safeParse(value);
        return row.success ? [row.data] : [];
      });
      const content: Record<string, InstallContent> = Object.create(null);
      // Own entries only: an install id is data from a file.
      for (const [installId, value] of Object.entries(parsed.content ?? {})) {
        content[installId] = { skills: value.skills as PackageSkill[], playbooks: value.playbooks as PackagePlaybook[] };
      }
      return { version: 1, presets, content, someUnreadable: presets.length < parsed.presets.length };
    } catch {
      const aside = unreadableCopy();
      renameSync(file, aside);
      console.error(`[presets] ${file} could not be read; kept it as ${aside}`);
      return empty;
    }
  };
  const save = (state: PresetFile) => {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    if (state.someUnreadable) copyFileSync(file, unreadableCopy());
    const used = new Set(state.presets.map((row) => row.installId));
    const content: Record<string, InstallContent> = Object.create(null);
    for (const [installId, value] of Object.entries(state.content)) if (used.has(installId)) content[installId] = value;
    writeFileAtomic(file, JSON.stringify({ version: 1, presets: state.presets, content }, null, 2), { mode: 0o600 });
  };
  const sameFilePreset = (row: StoredPreset, candidate: StoredPreset, state: PresetFile, content: InstallContent) =>
    row.packageId === candidate.packageId && row.release === candidate.release && row.key === candidate.key &&
    canonicalJson(storedPresetObject(row)) === canonicalJson(storedPresetObject(candidate)) &&
    canonicalJson(usedContent(row, state.content[row.installId])) === canonicalJson(usedContent(candidate, content));

  return {
    list: () => load().presets,
    resolve(id) {
      const state = load();
      const row = state.presets.find((candidate) => candidate.id === id);
      return row ? resolveRow(row, state.content[row.installId]) : null;
    },
    register(document, installId) {
      const pkg = document.package;
      const presets = pkg.presets ?? [];
      const added: Array<{ id: string; key: string; name: string }> = [];
      const existing: Array<{ id: string; key: string; name: string }> = [];
      const skipped: Array<{ part: string; reason: "too_many_presets" }> = [];
      if (!presets.length) return { added, existing, skipped };
      const state = load();
      const used = new Set(presets.flatMap((preset) => preset.skills ?? []));
      const usedPlaybooks = new Set(presets.flatMap((preset) => preset.playbooks ?? []));
      const content: InstallContent = {
        skills: (pkg.skills?.entries ?? []).filter((skill) => used.has(skill.name)),
        playbooks: (pkg.playbooks ?? []).filter((playbook) => usedPlaybooks.has(playbook.key)),
      };
      for (const preset of presets) {
        const row: StoredPreset = {
          id: randomUUID(),
          source: "file",
          installId,
          packageId: pkg.id,
          packageName: pkg.name,
          release: pkg.release,
          key: preset.key,
          name: preset.name,
          ...(preset.description !== undefined ? { description: preset.description } : {}),
          bot: structuredClone(preset.bot) as Record<string, unknown>,
          ...(preset.playbooks ? { playbooks: [...preset.playbooks] } : {}),
          ...(preset.skills ? { skills: [...preset.skills] } : {}),
          ...(preset.seed ? { seed: structuredClone(preset.seed) } : {}),
          addedAt: Date.now(),
        };
        const same = state.presets.find((candidate) => sameFilePreset(candidate, row, state, content));
        if (same) {
          existing.push({ id: same.id, key: same.key, name: same.name });
          continue;
        }
        if (state.presets.length >= MAX_STORED_PRESETS) {
          skipped.push({ part: `presets[${preset.key}]`, reason: "too_many_presets" });
          continue;
        }
        state.presets.push(row);
        added.push({ id: row.id, key: row.key, name: row.name });
      }
      if (added.length) {
        state.content[installId] = content;
        save(state);
      }
      return { added, existing, skipped };
    },
    remove(ids) {
      if (!ids.length) return;
      const drop = new Set(ids);
      const state = load();
      const kept = state.presets.filter((row) => !drop.has(row.id));
      if (kept.length === state.presets.length) return;
      save({ ...state, presets: kept });
    },
    removeFilePreset(id) {
      const state = load();
      const row = state.presets.find((candidate) => candidate.id === id);
      if (!row) return "not_found";
      save({ ...state, presets: state.presets.filter((candidate) => candidate.id !== id) });
      return "removed";
    },
  };
}

function usedContent(row: StoredPreset, content: InstallContent | undefined): InstallContent {
  const skills = new Set(row.skills ?? []);
  const playbooks = new Set(row.playbooks ?? []);
  return {
    skills: (content?.skills ?? []).filter((skill) => skills.has(skill.name)),
    playbooks: (content?.playbooks ?? []).filter((playbook) => playbooks.has(playbook.key)),
  };
}

export interface WireBotPreset {
  id: string;
  source: "file";
  key: string;
  name: string;
  description?: string;
  packageName: string;
  release: string;
  bot: PackagePreset["bot"];
  skills: Array<{ name: string; description: string }>;
  skillsEnabled: boolean;
  playbooks: string[];
  notes: string[];
}

export function listBotPresets(store: Pick<PresetStore, "list" | "resolve">): WireBotPreset[] {
  const wire: Array<WireBotPreset & { addedAt: number }> = [];
  for (const row of store.list()) {
    const resolved = store.resolve(row.id);
    if (!resolved) continue;
    const { preset } = resolved;
    wire.push({
      id: row.id,
      source: row.source,
      key: preset.key,
      name: preset.name,
      ...(preset.description ? { description: preset.description } : {}),
      packageName: row.packageName,
      release: row.release,
      bot: preset.bot,
      skills: resolved.skills.map((skill) => ({ name: skill.name, description: skill.description })),
      skillsEnabled: false,
      playbooks: resolved.playbooks.map((playbook) => playbook.name),
      notes: Object.keys(preset.seed?.memory ?? {}),
      addedAt: row.addedAt,
    });
  }
  return wire.sort((a, b) => b.addedAt - a.addedAt).map(({ addedAt: _addedAt, ...preset }) => preset);
}

export interface PresetApplyDeps {
  store: Pick<Store, "patchBot">;
  skills: Pick<AppSkillsHost, "addForBot">;
  memory: {
    writeIndex(botId: string, text: string): void;
    writeTopic(botId: string, name: string, text: string): void;
  };
}

export function applyPresetToBot(bot: BotRecord, resolved: ResolvedPreset, deps: PresetApplyDeps): { skills: string[]; notes: number } {
  const { row, preset } = resolved;
  const playbooks = (preset.playbooks ?? []).flatMap((key) => {
    const playbook = resolved.playbooks.find((candidate) => candidate.key === key);
    return playbook ? [{ ...playbook, triggers: [...playbook.triggers] }] : [];
  });
  const installed: InstalledPackageMetadata = {
    id: row.packageId,
    name: row.packageName,
    release: row.release,
    requiredApps: [],
    source: row.source,
    installId: row.installId,
    presetKey: row.key,
  };
  deps.store.patchBot(bot.id, { installedPackage: installed, ...(playbooks.length ? { playbooks } : {}) });
  const skills: string[] = [];
  for (const name of preset.skills ?? []) {
    const skill = resolved.skills.find((candidate) => candidate.name === name);
    if (!skill) throw new Error(`The preset's skill "${name}" is unavailable`);
    const added = deps.skills.addForBot(bot, { text: { skillMd: skill.instructions, files: [] }, source: skill.source ?? `package:${row.packageId}`, nameSuffix: row.packageId }, false);
    if ("error" in added) throw new Error(`The preset's skill "${name}" could not be added: ${added.error}`);
    skills.push(name);
  }
  let notes = 0;
  for (const [path, value] of Object.entries(preset.seed?.memory ?? {})) {
    if (path === "MEMORY.md") deps.memory.writeIndex(bot.id, value);
    else deps.memory.writeTopic(bot.id, path.slice("memory/".length), value);
    notes += 1;
  }
  return { skills, notes };
}
