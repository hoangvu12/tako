import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import type { AppSkillWire } from "../../../packages/shared/app-skills.ts";
import { isSkillName, parseSkillMd, readSkillFrontmatter, SKILL_FILE_MAX_BYTES, SKILL_NAME_MAX, SKILL_WARNINGS, withSkillName } from "../../../packages/shared/skill-md.ts";
import { writeFileAtomic } from "../atomic.ts";
import { DATA_DIR } from "../config.ts";
import { UNDO_STALE } from "../direct-apply.ts";
import { validRelative } from "../workspace-backup-paths.ts";
import { APP_SKILLS_DIR, dropFilesExcept, filesHere, filesIntact, keepSkillFiles, readKeptText, revisionOf, skillTextWarnings, withDistinctPaths, type SkillText } from "./files.ts";

const LIST_FILE = join(APP_SKILLS_DIR, "skills.json");
const KEEP_EARLIER_MS = 30 * 24 * 60 * 60_000;

const hash = z.string().regex(/^[a-f0-9]{64}$/);

export const packageStampSchema = z.object({
  installId: z.string().regex(/^[a-f0-9]{32}$/),
  key: z.string().min(1).max(64),
  release: z.string().min(1).max(40),
  r: hash,
  w: hash,
  via: z.literal("preset").optional(),
});
export type SkillPackageStamp = z.infer<typeof packageStampSchema>;

export const originSchema = z.object({
  device: z.string(),
  app: z.enum(["claudeCode", "codex", "gemini", "windsurf", "openhands", "pi", "folder"]),
  path: z.string(),
  importedRevision: hash,
});
export type SkillOrigin = z.infer<typeof originSchema>;

export const originSuffix = (app: SkillOrigin["app"]): string | undefined => (app === "folder" ? undefined : app === "claudeCode" ? "claude-code" : app);

export const appSkillSchema = z.object({
  id: z.string().min(1).max(64),
  aliases: z.array(z.string()).optional(),
  name: z.string().refine(isSkillName),
  description: z.string(),
  revision: hash,
  source: z.string(),
  addedAt: z.number(),
  changedAt: z.number(),
  everyBot: z.literal(true).optional(),
  everyBotSinceJoin: z.literal(true).optional(),
  personOnly: z.literal(true).optional(),
  license: z.string().optional(),
  compatibility: z.string().optional(),
  warnings: z.array(z.string()),
  readRevision: hash.optional(),
  foundBy: z.string().optional(),
  origins: z.array(originSchema).default([]),
  appliedStageId: z.string().optional(),
  package: packageStampSchema.optional(),
});
export type AppSkill = z.infer<typeof appSkillSchema>;

const listSchema = z.object({
  version: z.literal(1),
  skills: z.array(appSkillSchema),
  earlier: z.array(z.object({ skill: appSkillSchema, at: z.number() })),
  oldSkillsMoved: z.literal(true).optional(),
});
type List = z.infer<typeof listSchema>;

function load(): List {
  let text: string;
  try {
    text = readFileSync(LIST_FILE, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, skills: [], earlier: [] };
    throw error;
  }
  return listSchema.parse(JSON.parse(text));
}

let reported = false;
function loadOrNone(): List {
  try {
    return load();
  } catch (error) {
    if (!reported) console.error(`${LIST_FILE} could not be read, so no skill is used: ${error instanceof Error ? error.message : String(error)}`);
    reported = true;
    return { version: 1, skills: [], earlier: [] };
  }
}

export function oldSkillsMoved(): boolean {
  return load().oldSkillsMoved === true;
}
export const noteOldSkillsMoved = () => change((list) => { list.oldSkillsMoved = true; });

const changes = new EventEmitter();
export const onAppSkillsChange = (listener: () => void): void => { changes.on("change", listener); };

type Refused = { error: string };
const isRefused = (value: unknown): value is Refused => typeof value === "object" && value !== null && "error" in value;

function change<T>(apply: (list: List) => T | Refused): T | Refused {
  let list: List;
  try {
    list = load();
  } catch {
    return { error: "The app's list of skills could not be read, so nothing was changed." };
  }
  const before = JSON.stringify(list);
  const result = apply(list);
  if (isRefused(result) || JSON.stringify(list) === before) return result;
  mkdirSync(APP_SKILLS_DIR, { recursive: true, mode: 0o700 });
  writeFileAtomic(LIST_FILE, `${JSON.stringify(list, null, 2)}\n`, { mode: 0o600 });
  changes.emit("change");
  return result;
}

export const appSkillsOrThrow = (): AppSkill[] => load().skills;
export const appSkills = (): AppSkill[] => loadOrNone().skills.sort((a, b) => a.name.localeCompare(b.name));
export const appSkill = (idOrName: string): AppSkill | undefined =>
  loadOrNone().skills.find((skill) => skill.id === idOrName || skill.name === idOrName || skill.aliases?.includes(idOrName));

export const appSkillsEver = (): AppSkill[] => {
  const { skills, earlier } = loadOrNone();
  return [...skills, ...earlier.map((one) => one.skill)];
};

export const waitsFor = (skill: AppSkill): AppSkillWire["waiting"] =>
  !filesHere(skill) ? "files" : (skill.warnings.length && skill.readRevision !== skill.revision) || !filesIntact(skill) ? "read" : skill.foundBy ? "ask" : undefined;

export function appSkillWire(skill: AppSkill): AppSkillWire {
  const { id, aliases, name, description, everyBot, personOnly, source, addedAt } = skill;
  const waiting = waitsFor(skill);
  return {
    id, name, description, source, addedAt,
    warnings: waiting === "files" || filesIntact(skill) ? skill.warnings : [SKILL_WARNINGS.changed],
    ...(aliases ? { aliases } : {}),
    ...(everyBot ? { everyBot } : {}),
    ...(personOnly ? { personOnly } : {}),
    ...(waiting ? { waiting } : {}),
  };
}

export const appSkillText = (idOrName: string): SkillText | null => {
  const skill = appSkill(idOrName);
  return skill ? readKeptText(skill) : null;
};

type FromText = Pick<AppSkill, "name" | "description" | "revision" | "warnings" | "personOnly" | "license" | "compatibility">;

export const personOnlyMark = (skillMd: string): { personOnly?: true } =>
  (/^(?:true|yes|on|1)$/i.test(readSkillFrontmatter(skillMd)?.fields["disable-model-invocation"] ?? "") ? { personOnly: true } : {});

function fromText(text: SkillText): FromText | Refused {
  if (Buffer.byteLength(text.skillMd, "utf8") > SKILL_FILE_MAX_BYTES) return { error: `SKILL.md is larger than ${SKILL_FILE_MAX_BYTES / 1024}KB` };
  const parsed = parseSkillMd(text.skillMd);
  if ("error" in parsed) return parsed;
  return {
    name: parsed.name,
    description: parsed.description,
    revision: revisionOf(text),
    warnings: skillTextWarnings(text),
    ...personOnlyMark(text.skillMd),
    ...(parsed.license ? { license: parsed.license } : {}),
    ...(parsed.compatibility ? { compatibility: parsed.compatibility } : {}),
  };
}

export const namedSkillText = (text: SkillText, name: string): SkillText =>
  ({ ...text, skillMd: withSkillName(text.skillMd, name) });

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, "");
const suffixed = (name: string, suffix: string) => `${name.slice(0, SKILL_NAME_MAX - suffix.length - 1).replace(/-+$/, "")}-${suffix}`;

const nameTaken = (skills: readonly AppSkill[], name: string) => skills.some((one) => one.name === name);

function sameSkillIn(skills: readonly AppSkill[], skill: AppSkill): AppSkill | undefined {
  const sameText = skills.filter((one) => one.revision === skill.revision);
  return sameText.find((one) => one.name === skill.name) ?? (nameTaken(skills, skill.name) ? sameText[0] : undefined);
}

function freeName(skills: readonly AppSkill[], wanted: string, nameSuffix: string): string {
  const suffix = slug(nameSuffix) || "2";
  let name = wanted;
  for (let attempt = 1; nameTaken(skills, name); attempt += 1) name = suffixed(wanted, attempt === 1 ? suffix : `${suffix}-${attempt}`);
  return name;
}

const samePlace = (a: SkillOrigin, b: SkillOrigin) => a.device === b.device && a.path === b.path;
export const joinOrigins = (known: readonly SkillOrigin[], newer: readonly SkillOrigin[]): SkillOrigin[] => [
  ...known.map((one) => newer.find((other) => samePlace(one, other)) ?? one),
  ...newer.filter((one) => !known.some((other) => samePlace(one, other))),
];

export function placeSkill(skills: AppSkill[], skill: AppSkill, nameSuffix: string): { skill: AppSkill; added: boolean } {
  const held = sameSkillIn(skills, skill);
  if (held) {
    const others = [skill.id, ...(skill.aliases ?? [])].filter((id) => id && id !== held.id && !held.aliases?.includes(id));
    if (others.length) held.aliases = [...(held.aliases ?? []), ...others];
    held.origins = joinOrigins(held.origins, skill.origins);
    return { skill: held, added: false };
  }
  const added = { ...skill, name: freeName(skills, skill.name, nameSuffix) };
  skills.push(added);
  return { skill: added, added: true };
}

export interface NewSkill extends Partial<Pick<AppSkill, "everyBot" | "foundBy" | "appliedStageId" | "package">> {
  text: SkillText;
  trusted?: boolean;
  source: string;
  nameSuffix: string;
  origins?: ReadonlyArray<Omit<SkillOrigin, "importedRevision">>;
}

const seenNow = (origins: NewSkill["origins"], { revision }: Pick<AppSkill, "revision">): SkillOrigin[] => (origins ?? []).map((origin) => ({ ...origin, importedRevision: revision }));
const readMark = (trusted: boolean | undefined, text: Pick<AppSkill, "warnings" | "revision">) => (trusted && text.warnings.length ? { readRevision: text.revision } : {});

export function addAppSkill({ text: given, source, nameSuffix, origins, trusted, ...extras }: NewSkill): { skill: AppSkill; added: boolean } | Refused {
  const text = withDistinctPaths(given), read = fromText(text);
  if ("error" in read) return read;
  return change((list) => {
    const now = Date.now();
    const placed = placeSkill(list.skills, { ...read, ...extras, id: "", source, addedAt: now, changedAt: now, origins: seenNow(origins, read) }, nameSuffix);
    if (placed.added) placed.skill.id = randomUUID().replaceAll("-", "").slice(0, 16);
    Object.assign(placed.skill, readMark(trusted, placed.skill));
    keepSkillFiles(placed.skill, text);
    return placed;
  });
}

const missing = (idOrName: string): Refused => ({ error: `There is no skill "${idOrName}" in the app.` });

export function patchAppSkill(id: string, patch: (skill: AppSkill) => void): AppSkill | Refused {
  return change((list) => {
    const skill = list.skills.find((one) => one.id === id);
    if (!skill) return missing(id);
    const before = JSON.stringify(skill);
    patch(skill);
    if (JSON.stringify(skill) !== before) skill.changedAt = Date.now();
    return skill;
  });
}

export const keepOnlyAppSkills = (before: readonly AppSkill[]) => change((list) => {
  const ids = new Set(before.map((skill) => skill.id));
  list.skills = list.skills.filter((skill) => ids.has(skill.id));
});

export const setEveryBot = (id: string, everyBot: boolean): AppSkill | Refused => patchAppSkill(id, (skill) => {
  delete skill.everyBot;
  delete skill.everyBotSinceJoin;
  if (!everyBot) return;
  skill.everyBot = true;
  delete skill.foundBy;
});

export const acceptFoundSkill = (id: string): AppSkill | Refused => patchAppSkill(id, (skill) => { delete skill.foundBy; });
export const markSkillRead = (id: string): AppSkill | Refused => patchAppSkill(id, (skill) => {
  if (skill.warnings.length) skill.readRevision = skill.revision;
  delete skill.foundBy;
});

export function replaceAppSkill(id: string, given: SkillText, { trusted, origins, ...extras }: Partial<Pick<NewSkill, "source" | "appliedStageId" | "origins" | "trusted">> = {}): AppSkill | Refused {
  return change((list) => {
    const skill = list.skills.find((one) => one.id === id);
    if (!skill) return missing(id);
    const text = withDistinctPaths(given), read = fromText(text);
    if ("error" in read) return read;
    if (read.name !== skill.name) return { error: `The skill is named "${read.name}", not "${skill.name}".` };
    keepSkillFiles(read, text);
    const now = Date.now();
    list.earlier.push({ skill: { ...skill }, at: now });
    for (const key of ["personOnly", "license", "compatibility", "appliedStageId"] as const) delete skill[key];
    return Object.assign(skill, read, readMark(trusted, read), extras, { origins: joinOrigins(skill.origins, seenNow(origins, read)), changedAt: now });
  });
}

export function removeAppSkill(id: string): AppSkill | Refused {
  return change((list) => {
    const at = list.skills.findIndex((one) => one.id === id);
    if (at < 0) return missing(id);
    const [skill] = list.skills.splice(at, 1);
    list.earlier.push({ skill: skill!, at: Date.now() });
    return skill!;
  });
}

type AsItIsNow = { revision: string } | "removed";
function earlierToPutBack(list: List, id: string, revision: string, now: AsItIsNow): AppSkill | Refused {
  const current = list.skills.find((one) => one.id === id);
  if (now === "removed" ? current : current?.revision !== now.revision) return { error: UNDO_STALE };
  const earlier = list.earlier.findLast((one) => one.skill.id === id && one.skill.revision === revision)?.skill;
  if (!earlier || !filesIntact(earlier)) return { error: "The earlier text is no longer kept, so this can't be undone." };
  if (!current && nameTaken(list.skills, earlier.name)) return { error: `Another skill is named "${earlier.name}" now, so this can't be undone.` };
  return earlier;
}
export function whyNotPutBack(id: string, revision: string, now: AsItIsNow): Refused | null {
  const earlier = earlierToPutBack(loadOrNone(), id, revision, now);
  return "error" in earlier ? earlier : null;
}

export function putBackAppSkill(id: string, revision: string, now: AsItIsNow): AppSkill | Refused {
  return change((list) => {
    const earlier = earlierToPutBack(list, id, revision, now), current = list.skills.findIndex((one) => one.id === id);
    if ("error" in earlier) return earlier;
    const { aliases, everyBot, everyBotSinceJoin, origins } = list.skills[current] ?? earlier;
    const back = { ...earlier, aliases, everyBot, everyBotSinceJoin, origins: joinOrigins(origins, earlier.origins), changedAt: Date.now() };
    list.skills.splice(current < 0 ? list.skills.length : current, current < 0 ? 0 : 1, back);
    return back;
  });
}

export const skillTextSchema = z.object({ skillMd: z.string(), files: z.array(z.object({ path: z.string().refine(validRelative), content: z.string(), executable: z.boolean() })) });
export const carriedSkillSchema = appSkillSchema.extend({ text: skillTextSchema.optional() });
export type CarriedSkill = z.infer<typeof carriedSkillSchema>;

export function carriedSkill(skill: AppSkill): CarriedSkill {
  const text = readKeptText(skill);
  return text ? { ...skill, text: { skillMd: text.skillMd, files: [...text.files] } } : skill;
}

export function takeInSkill({ text, everyBot: _everyBotThere, everyBotSinceJoin: _sinceJoin, ...skill }: CarriedSkill, nameSuffix: string): AppSkill | Refused {
  return change((list) => {
    const here = list.skills.find((one) => one.id === skill.id || one.aliases?.includes(skill.id));
    if (here) return here;
    if (!text) return { error: SKILL_WARNINGS.changed };
    const placed = placeSkill(list.skills, skill, nameSuffix).skill;
    keepSkillFiles(placed, text);
    return placed;
  });
}

export const takeAppSkills = (skills: readonly AppSkill[]): AppSkill[] | Refused => change((list) => {
  const kept = new Set(skills.map((skill) => skill.id)), now = Date.now();
  list.earlier.push(...list.skills.filter((skill) => !kept.has(skill.id)).map((skill) => ({ skill, at: now })));
  return list.skills = [...skills];
});

export function forgetEarlierSkills(now = Date.now()): void {
  const kept = change((list) => {
    list.earlier = list.earlier.filter(({ skill: { origins }, at }) => now - at < KEEP_EARLIER_MS || origins.some(({ app, path }) => app === "folder" && existsSync(join(DATA_DIR, path))));
    return { revisions: [...list.skills, ...list.earlier.map((one) => one.skill)] };
  });
  if (!("error" in kept)) dropFilesExcept(kept.revisions);
}
