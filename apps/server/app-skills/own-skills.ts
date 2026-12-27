import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import type { SkillListing } from "../../../packages/shared/app-skills.ts";
import { isSkillName, parseSkillMd, readSkillFrontmatter, SKILL_FILE_MAX_BYTES, SKILL_NAME_MAX } from "../../../packages/shared/skill-md.ts";
import { writeFileAtomic } from "../atomic.ts";
import { DATA_DIR } from "../config.ts";
import { UNDO_STALE } from "../direct-apply.ts";
import { validRelative } from "../workspace-backup-paths.ts";
import { dropFilesExcept, filesIntact, keepSkillFiles, readKeptText, revisionOf, skillTextWarnings, withDistinctPaths, type SkillText } from "./files.ts";

const LISTS_DIR = join(DATA_DIR, "skill-state");
const KEEP_EARLIER_MS = 30 * 24 * 60 * 60_000;

export const hash = z.string().regex(/^[a-f0-9]{64}$/);

export const ownSkillSchema = z.object({
  name: z.string().refine(isSkillName),
  description: z.string(),
  revision: hash,
  source: z.string(),
  addedAt: z.number(),
  off: z.literal(true).optional(),
  personOnly: z.literal(true).optional(),
  license: z.string().optional(),
  compatibility: z.string().optional(),
  warnings: z.array(z.string()),
  readRevision: hash.optional(),
  foundBy: z.string().optional(),
  folder: z.string().optional(),
  appliedStageId: z.string().optional(),
});
export type OwnSkill = z.infer<typeof ownSkillSchema>;

const listSchema = z.object({ skills: z.array(ownSkillSchema), earlier: z.array(z.object({ skill: ownSkillSchema, at: z.number() })) });
type List = z.infer<typeof listSchema>;

const LIST = "own-skills.json";
const listFile = (botId: string) => join(LISTS_DIR, botId, LIST);

function load(botId: string): List {
  let text: string;
  try {
    text = readFileSync(listFile(botId), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { skills: [], earlier: [] };
    throw error;
  }
  return listSchema.parse(JSON.parse(text));
}

const reported = new Set<string>();
function loadOrNone(botId: string): List {
  try {
    return load(botId);
  } catch (error) {
    if (!reported.has(botId)) console.error(`${listFile(botId)} could not be read, so this bot uses none of its skills: ${error instanceof Error ? error.message : String(error)}`);
    reported.add(botId);
    return { skills: [], earlier: [] };
  }
}

const changes = new EventEmitter();
export const onOwnSkillsChange = (listener: () => void): void => { changes.on("change", listener); };

export type Refused = { error: string };
const isRefused = (value: unknown): value is Refused => typeof value === "object" && value !== null && "error" in value;

function saveOwnSkills(botId: string, list: List): void {
  mkdirSync(join(LISTS_DIR, botId), { recursive: true, mode: 0o700 });
  writeFileAtomic(listFile(botId), `${JSON.stringify(list, null, 2)}\n`, { mode: 0o600 });
}

function change<T>(botId: string, apply: (list: List) => T | Refused): T | Refused {
  let list: List;
  try {
    list = load(botId);
  } catch {
    return { error: "This bot's skills could not be read, so nothing was changed." };
  }
  const before = JSON.stringify(list);
  const result = apply(list);
  if (isRefused(result) || JSON.stringify(list) === before) return result;
  saveOwnSkills(botId, list);
  changes.emit("change");
  return result;
}

export const ownSkills = (botId: string): OwnSkill[] => loadOrNone(botId).skills.sort((a, b) => a.name.localeCompare(b.name));
export const ownSkill = (botId: string, name: string): OwnSkill | undefined => loadOrNone(botId).skills.find((skill) => skill.name === name);
export const ownSkillsEver = (botId: string): OwnSkill[] => {
  const { skills, earlier } = loadOrNone(botId);
  return [...skills, ...earlier.map((one) => one.skill)];
};

export const waitsFor = (skill: OwnSkill): SkillListing["waiting"] =>
  (skill.warnings.length && skill.readRevision !== skill.revision) || !filesIntact(skill) ? "read" : skill.foundBy ? "ask" : undefined;
export const inUse = (skill: OwnSkill): boolean => !skill.off && !waitsFor(skill);

export const ownSkillText = (botId: string, name: string): SkillText | null => {
  const skill = ownSkill(botId, name);
  return skill ? readKeptText(skill) : null;
};

export const personOnlyMark = (skillMd: string): { personOnly?: true } =>
  (/^(?:true|yes|on|1)$/i.test(readSkillFrontmatter(skillMd)?.fields["disable-model-invocation"] ?? "") ? { personOnly: true } : {});

type FromText = Pick<OwnSkill, "name" | "description" | "revision" | "warnings" | "personOnly" | "license" | "compatibility">;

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

const suffixed = (name: string, suffix: string) => `${name.slice(0, SKILL_NAME_MAX - suffix.length - 1).replace(/-+$/, "")}-${suffix}`;

function freeName({ skills }: List, wanted: string): string {
  let name = wanted;
  for (let attempt = 2; skills.some((one) => one.name === name); attempt += 1) name = suffixed(wanted, String(attempt));
  return name;
}

function place(list: List, skill: OwnSkill): { skill: OwnSkill; added: boolean } {
  const held = list.skills.find((one) => one.revision === skill.revision && one.name === skill.name);
  if (held) return { skill: held, added: false };
  const added = { ...skill, name: freeName(list, skill.name) };
  list.skills.push(added);
  return { skill: added, added: true };
}

const readMark = (trusted: boolean | undefined, text: Pick<OwnSkill, "warnings" | "revision">) => (trusted && text.warnings.length ? { readRevision: text.revision } : {});

export interface NewSkill extends Pick<OwnSkill, "source" | "off" | "foundBy" | "folder" | "appliedStageId"> {
  text: SkillText;
  trusted?: boolean;
}

export function addOwnSkill(botId: string, { text: given, trusted, ...extras }: NewSkill): { skill: OwnSkill; added: boolean } | Refused {
  const text = withDistinctPaths(given), read = fromText(text);
  if ("error" in read) return read;
  return change(botId, (list) => {
    const placed = place(list, { ...read, ...extras, addedAt: Date.now() });
    Object.assign(placed.skill, readMark(trusted, placed.skill));
    keepSkillFiles(placed.skill, text);
    return placed;
  });
}

const missing = (name: string): Refused => ({ error: `This bot has no skill named "${name}".` });

function patchOwnSkill(botId: string, name: string, patch: (skill: OwnSkill) => void): OwnSkill | Refused {
  return change(botId, (list) => {
    const skill = list.skills.find((one) => one.name === name);
    if (!skill) return missing(name);
    patch(skill);
    return skill;
  });
}

export const switchOwnSkill = (botId: string, name: string, on: boolean): OwnSkill | Refused => patchOwnSkill(botId, name, (skill) => {
  if (!on) skill.off = true;
  else {
    delete skill.off;
    delete skill.foundBy;
  }
});

export const markSkillRead = (botId: string, name: string): OwnSkill | Refused => patchOwnSkill(botId, name, (skill) => {
  if (skill.warnings.length) skill.readRevision = skill.revision;
  delete skill.foundBy;
});

export function replaceOwnSkill(botId: string, name: string, given: SkillText, { trusted, ...extras }: Partial<Pick<NewSkill, "source" | "appliedStageId" | "trusted">> = {}): OwnSkill | Refused {
  return change(botId, (list) => {
    const skill = list.skills.find((one) => one.name === name);
    if (!skill) return missing(name);
    const text = withDistinctPaths(given), read = fromText(text);
    if ("error" in read) return read;
    if (read.name !== name) return { error: `The skill is named "${read.name}", not "${name}".` };
    keepSkillFiles(read, text);
    list.earlier.push({ skill: { ...skill }, at: Date.now() });
    for (const key of ["personOnly", "license", "compatibility", "appliedStageId"] as const) delete skill[key];
    return Object.assign(skill, read, readMark(trusted, read), extras);
  });
}

export function removeOwnSkill(botId: string, name: string): OwnSkill | Refused {
  return change(botId, (list) => {
    const at = list.skills.findIndex((one) => one.name === name);
    if (at < 0) return missing(name);
    const [skill] = list.skills.splice(at, 1);
    list.earlier.push({ skill: skill!, at: Date.now() });
    return skill!;
  });
}

type AsItIsNow = { revision: string } | "removed";
function earlierToPutBack({ skills, earlier }: List, name: string, revision: string, now: AsItIsNow): OwnSkill | Refused {
  const current = skills.find((one) => one.name === name);
  if (now === "removed" ? current : current?.revision !== now.revision) return { error: UNDO_STALE };
  const before = earlier.findLast(({ skill }) => skill.name === name && skill.revision === revision)?.skill;
  return before && filesIntact(before) ? before : { error: "The earlier text is no longer kept, so this can't be undone." };
}
export function whyNotPutBack(botId: string, name: string, revision: string, now: AsItIsNow): Refused | null {
  const earlier = earlierToPutBack(loadOrNone(botId), name, revision, now);
  return "error" in earlier ? earlier : null;
}

export function putBackOwnSkill(botId: string, name: string, revision: string, now: AsItIsNow): OwnSkill | Refused {
  return change(botId, (list) => {
    const earlier = earlierToPutBack(list, name, revision, now);
    if ("error" in earlier) return earlier;
    const current = list.skills.find((one) => one.name === name), back = { ...earlier, off: current ? current.off : earlier.off };
    list.skills = [...list.skills.filter((one) => one !== current), back];
    return back;
  });
}

export const skillTextSchema = z.object({ skillMd: z.string(), files: z.array(z.object({ path: z.string().refine(validRelative), content: z.string(), executable: z.boolean() })) });
export const carriedSkillSchema = ownSkillSchema.extend({ text: skillTextSchema });
export type CarriedSkill = z.infer<typeof carriedSkillSchema>;

export const carriedSkills = (botId: string): CarriedSkill[] => ownSkills(botId).flatMap((skill) => {
  const text = readKeptText(skill);
  return text ? [{ ...skill, text: { skillMd: text.skillMd, files: [...text.files] } }] : [];
});

export function takeInSkills(botId: string, carried: readonly CarriedSkill[]): void {
  const taken = change(botId, (list) => {
    for (const { text, ...skill } of carried) keepSkillFiles(place(list, skill).skill, text);
  });
  if (isRefused(taken)) throw new Error(taken.error);
}

export function takeInSkillsNeverHeld(botId: string, { skills, earlier }: List): void {
  const taken = change(botId, (list) => {
    const held = new Set([...list.skills, ...list.earlier.map((one) => one.skill)].map((skill) => skill.revision));
    for (const skill of skills) if (!held.has(skill.revision)) place(list, skill);
    list.earlier.unshift(...earlier.filter(({ skill }) => !held.has(skill.revision)));
  });
  if (isRefused(taken)) throw new Error(taken.error);
}

function botsWithLists(): string[] {
  try {
    return readdirSync(LISTS_DIR).filter((botId) => existsSync(listFile(botId)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export function forgetEarlierSkills(now = Date.now()): void {
  const kept = botsWithLists().map((botId) => change(botId, (list) => {
    list.earlier = list.earlier.filter(({ skill, at }) => skill.folder || now - at < KEEP_EARLIER_MS);
    return [...list.skills, ...list.earlier.map((one) => one.skill)];
  }));
  const everyListRead = kept.every((skills) => !isRefused(skills));
  if (everyListRead) dropFilesExcept(kept.flatMap((skills) => (isRefused(skills) ? [] : skills)));
}
