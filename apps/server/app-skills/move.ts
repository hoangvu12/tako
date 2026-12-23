import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { z } from "zod";

import { withSwitch } from "../../../packages/shared/app-skills.ts";
import { isSkillName } from "../../../packages/shared/skill-md.ts";
import { DATA_DIR } from "../config.ts";
import { findSkills, foundSkillText, thisMachine, type SetupMachine } from "../setup-import.ts";
import type { BotRecord } from "../store.ts";
import { APP_SKILLS_DIR, readFileNoFollow, readSkillFolder, type SkillText } from "./files.ts";
import { linkTarget, unlinkOldSkills } from "./links.ts";
import { addAppSkill, appSkills, noteOldSkillsMoved, oldSkillsMoved, originSuffix, packageStampSchema, patchAppSkill, setEveryBot, type AppSkill, type NewSkill } from "./list.ts";
import { piAgentDir, piSettingsSkillFolders, type SkillEngine } from "./project-skills.ts";
import { skillReferencesSha256 } from "./written.ts";

export interface OldSkillsDeps {
  device: string;
  bots(): readonly BotRecord[];
  save(botId: string, patch: Partial<BotRecord>): void;
  engineOf(bot: BotRecord): SkillEngine | undefined;
  machine?: SetupMachine;
}

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const LIBRARY = "skills-library", IMPORTED = "imported-skills", IMPORTED_INDEX = join("skill-state", "imported-skills.json");
const libraryIndex = z.record(z.string(), z.object({ source: z.string(), sha256: hash, reviewState: z.enum(["approved", "disabled"]), everyBot: z.boolean().optional(), package: packageStampSchema.optional() }));
const importedIndex = z.record(z.string(), z.object({ source: z.enum(["claudeCode", "codex", "gemini", "windsurf", "openhands"]), origin: z.string(), label: z.string(), filesSha256: hash, warnings: z.array(z.string()) }));
const ownIndex = z.record(z.string(), z.object({ enabled: z.boolean(), source: z.string(), sha256: hash, referencesSha256: hash.optional(), appliedStageId: z.string().optional(), storageRevision: hash.optional(), package: packageStampSchema.optional() }));
const choicesFile = z.object({ off: z.array(z.string()), on: z.record(z.string(), hash).default({}), onlyOn: z.array(z.string()).optional() });

function read<T>(path: string, schema: z.ZodType<T>, empty: T): T {
  try {
    return schema.parse(JSON.parse(readFileSync(join(DATA_DIR, path), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error(`skills: ${path} could not be read, so its skills are not in the app's list: ${error instanceof Error ? error.message : String(error)}`);
    return empty;
  }
}
const CLAUDE_LINK = join(DATA_DIR, "claude-user-skills", ".claude", "skills");
const lastClaudeTurnHadThem = () => linkTarget(CLAUDE_LINK) !== null;
const settings = (path: string) => read(path, z.record(z.string(), z.unknown()), {});

function oldSettings(): { library: boolean; claudeSkills: boolean } {
  const features = z.record(z.string(), z.unknown()).catch({}).parse(settings("config.json").features);
  const claudeSkills = settings("app-settings.json").claudeUserSkills ?? features.claudeUserSkills;
  return { library: features.skillsLibrary === true, claudeSkills: typeof claudeSkills === "boolean" ? claudeSkills : lastClaudeTurnHadThem() };
}
const named = <T>(index: Record<string, T>) => Object.entries(index).filter(([name]) => isSkillName(name));
const sha256 = (content: string | Buffer) => createHash("sha256").update(content).digest("hex");

function importedCopyHash(folder: string): string {
  const lines = (at: string, prefix: string): string[] => readdirSync(at).sort().flatMap((name) => {
    const full = join(at, name), path = `${prefix}${name}`, info = lstatSync(full);
    if (info.isDirectory()) return [`d ${path}\n`, ...lines(full, `${path}/`)];
    return [`f ${(info.mode & 0o100) !== 0 ? "x" : "-"} ${path} ${sha256(readFileNoFollow(full) ?? "")}\n`];
  });
  return sha256(lines(folder, "").join(""));
}

interface Use { name: string; skill: AppSkill; on: boolean }
type Choices = z.infer<typeof choicesFile>;
type OldBotRecord = BotRecord & { assignedSkills?: string[] };
type Place = (bot: BotRecord, choices: Choices) => Use[];

function add(skill: NewSkill): AppSkill | null {
  const added = addAppSkill(skill);
  if ("skill" in added) return added.skill;
  console.warn(`skills: one from ${skill.source} is not in the app's list: ${added.error}`);
  return null;
}
const everyBot = (skill: AppSkill): AppSkill => {
  const changed = setEveryBot(skill.id, true);
  return "error" in changed ? skill : changed;
};

const borrowedOff = (choices: Choices, name: string, given = false) => choices.off.includes(name) || (!given && choices.onlyOn !== undefined && !choices.onlyOn.includes(name));

function fromLibrary(inUse: boolean): Place {
  const skills = named(read(join(LIBRARY, "index.json"), libraryIndex, {})).flatMap(([name, entry]) => {
    const skillMd = readFileNoFollow(join(DATA_DIR, LIBRARY, "skills", name, "SKILL.md"))?.toString("utf8");
    if (skillMd === undefined) return [];
    const usable = inUse && entry.reviewState === "approved" && sha256(skillMd) === entry.sha256;
    const skill = add({ text: { skillMd, files: [] }, source: entry.source, nameSuffix: "library", trusted: usable, ...(entry.package ? { package: entry.package } : {}) });
    return skill ? [{ name, usable, everyBot: entry.everyBot === true, skill: usable && entry.everyBot ? everyBot(skill) : skill }] : [];
  });
  return (bot, choices) => {
    const given = (bot as OldBotRecord).assignedSkills ?? [];
    return skills.filter(({ name, usable, everyBot: all }) => usable && (all || given.includes(name)))
      .map(({ name, skill }) => ({ name, skill, on: !borrowedOff(choices, name, given.includes(name)) }));
  };
}

function fromImports(device: string): Place {
  const skills = named(read(IMPORTED_INDEX, importedIndex, {})).flatMap(([name, entry]) => {
    const folder = join(DATA_DIR, IMPORTED, name), text = readSkillFolder(folder);
    if (!text) return [];
    const usable = importedCopyHash(folder) === entry.filesSha256, flagged = entry.warnings.length > 0;
    const skill = add({ text, source: entry.label, nameSuffix: originSuffix(entry.source)!, origin: { device, app: entry.source, path: entry.origin } });
    return skill ? [{ name, usable, flagged, was: entry.filesSha256, skill }] : [];
  });
  return (_bot, choices) => skills.filter(({ usable }) => usable).map(({ name, flagged, was, skill }) => {
    const readHere = flagged && choices.on[name] === was;
    if (readHere) patchAppSkill(skill.id, (kept) => { kept.readRevision = kept.revision; });
    return { name, skill, on: !borrowedOff(choices, name) && (!flagged || readHere) };
  });
}

function homeFolders(engine: SkillEngine | undefined, claudeSkills: boolean, home: string): string[] {
  const env = { ...process.env, ...engine?.environment }, shared = join(home, ".agents", "skills");
  if (engine?.driverKind === "claudeAgent") return claudeSkills ? [join(home, ".claude", "skills")] : [];
  if (engine?.driverKind === "piAgent") return [...piSettingsSkillFolders(piAgentDir(env, home), home), join(piAgentDir(env, home), "skills"), shared];
  if (engine?.driverKind !== "codex") return [];
  const signedInApartFromCodexHome = (engine.config as { authMode?: unknown } | undefined)?.authMode === "chatgpt-plan";
  if (signedInApartFromCodexHome) return [shared];
  return [join(env.CODEX_HOME && isAbsolute(env.CODEX_HOME) ? env.CODEX_HOME : join(home, ".codex"), "skills"), shared];
}

function fromHomeFolders(deps: OldSkillsDeps, claudeSkills: boolean): Place {
  const machine = deps.machine ?? thisMachine(), found = findSkills(machine), taken = new Map<string, AppSkill | null>();
  return (bot, choices) => {
    const folders = homeFolders(deps.engineOf(bot), claudeSkills, machine.home);
    return found.filter((skill) => skill.folder && skill.origins.some((path) => folders.includes(dirname(path)))).flatMap((skill) => {
      const origin = skill.origins[0]!, held = appSkills().find((one) => one.origin?.device === deps.device && skill.origins.includes(one.origin.path));
      const kept = taken.get(origin) ?? held
        ?? add({ text: foundSkillText(machine, skill).text, source: skill.label, nameSuffix: originSuffix(skill.source)!, trusted: true, origin: { device: deps.device, app: skill.source, path: origin } });
      taken.set(origin, kept);
      return kept ? [{ name: skill.name, skill: kept, on: !choices.off.includes(skill.name) }] : [];
    });
  };
}

const ownFolder = (botId: string) => join("workspaces", botId, "skills");
const ownSkills = (botId: string) => read(join("skill-state", botId, "skills.json"), ownIndex, {});

function approvedText(folder: string, referencesSha256: string | undefined): SkillText | null {
  const skillMd = readFileNoFollow(join(folder, "SKILL.md"))?.toString("utf8");
  return skillMd === undefined ? null : { skillMd, files: referencesSha256 ? readSkillFolder(folder)?.files.filter((file) => file.path.startsWith("references/")) ?? [] : [] };
}

const fromOwn: Place = (bot) => named(ownSkills(bot.id)).flatMap(([name, entry]) => {
  const text = approvedText(join(DATA_DIR, ownFolder(bot.id), entry.storageRevision ? join(".revisions", entry.storageRevision) : name), entry.referencesSha256);
  if (!text) return [];
  const on = entry.enabled && sha256(text.skillMd) === entry.sha256 && skillReferencesSha256(text.files) === entry.referencesSha256;
  const skill = add({ text, source: entry.source, nameSuffix: bot.name, trusted: on, ...(entry.appliedStageId ? { appliedStageId: entry.appliedStageId } : {}), ...(entry.package ? { package: entry.package } : {}) });
  return skill ? [{ name, skill, on }] : [];
});

function setSwitches(bot: BotRecord, uses: readonly Use[], off: readonly string[], save: OldSkillsDeps["save"]): void {
  const decided = new Set<string>(), wanted = new Map<string, { skill: AppSkill; on: boolean }>();
  for (const use of uses) {
    const hiddenByAnEarlierPlace = decided.has(use.name);
    decided.add(use.name);
    if (!wanted.has(use.skill.id)) wanted.set(use.skill.id, { skill: use.skill, on: !hiddenByAnEarlierPlace && use.on });
  }
  let switches = { skillsOn: bot.skillsOn ?? [], skillsOff: [...new Set([...(bot.skillsOff ?? []), ...off.filter((name) => !decided.has(name))])] };
  for (const { skill, on } of wanted.values()) switches = withSwitch(switches, skill, on);
  save(bot.id, switches);
}

function putAside(path: string): void {
  const from = join(DATA_DIR, path), to = join(APP_SKILLS_DIR, "before", path);
  if (!lstatSync(from, { throwIfNoEntry: false })) return;
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
  renameSync(from, to);
}

function putOldPlacesAside({ bots, save }: OldSkillsDeps): void {
  for (const bot of bots()) {
    const { id } = bot;
    if ((bot as OldBotRecord).assignedSkills) save(id, { assignedSkills: undefined } as Partial<OldBotRecord>);
    unlinkOldSkills(id);
    for (const [name] of named(ownSkills(id))) putAside(join(ownFolder(id), name));
    putAside(join(ownFolder(id), ".revisions"));
    for (const file of ["reviewed-revisions", "managed-links.json", "task-links", "link-removal", "imported-skills.json", "skills.json"]) putAside(join("skill-state", id, file));
  }
  for (const path of [LIBRARY, IMPORTED, IMPORTED_INDEX]) putAside(path);
  if (linkTarget(CLAUDE_LINK)) unlinkSync(CLAUDE_LINK);
}

function moveIntoList(deps: OldSkillsDeps): void {
  const were = oldSettings();
  const imports = fromImports(deps.device), library = fromLibrary(were.library), home = fromHomeFolders(deps, were.claudeSkills);
  const uses = deps.bots().map((bot) => {
    const choices = read(join("skill-state", bot.id, "imported-skills.json"), choicesFile, { off: [], on: {} });
    return { bot, off: choices.off, uses: [fromOwn, library, imports, home].flatMap((place) => place(bot, choices)) };
  });
  for (const { bot, uses: its, off } of uses) setSwitches(bot, its, off, deps.save);
  const noted = noteOldSkillsMoved();
  if (noted && "error" in noted) throw new Error(noted.error);
}

export function moveOldSkills(deps: OldSkillsDeps): void {
  if (!oldSkillsMoved()) moveIntoList(deps);
  putOldPlacesAside(deps);
}

