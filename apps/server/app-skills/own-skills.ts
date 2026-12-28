import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import type { ChangedBy, SkillChange, SkillListing } from "../../../packages/shared/app-skills.ts";
import { isSkillName, parseSkillMd, readSkillFrontmatter, SKILL_FILE_MAX_BYTES, SKILL_NAME_MAX } from "../../../packages/shared/skill-md.ts";
import { writeFileAtomic } from "../atomic.ts";
import { DATA_DIR } from "../config.ts";
import { UNDO_STALE } from "../direct-apply.ts";
import { validRelative } from "../workspace-backup-paths.ts";
import { dropFilesExcept, filesIntact, keepSkillFiles, readKeptText, revisionOf, skillTextWarnings, withDistinctPaths, type SkillText } from "./files.ts";

const LISTS_DIR = join(DATA_DIR, "skill-state");
const KEEP_EARLIER_MS = 30 * 24 * 60 * 60_000;

export const hash = z.string().regex(/^[a-f0-9]{64}$/);

const changedBy: z.ZodType<ChangedBy> = z.union([z.literal("person"), z.object({ botId: z.string() })]);
const changeSchema = z.object({ id: z.string(), at: z.number(), by: changedBy, after: hash });
const loggedChangeSchema = z.discriminatedUnion("did", [
  changeSchema.extend({ did: z.literal("wrote") }),
  changeSchema.extend({ did: z.enum(["edited", "rolled-back"]), before: hash, line: z.string().optional() }),
]);
type LoggedChange = z.infer<typeof loggedChangeSchema>;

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
  folder: z.string().optional(),
  appliedStageId: z.string().optional(),
  changes: z.array(loggedChangeSchema).default([]),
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
  (skill.warnings.length && skill.readRevision !== skill.revision) || !filesIntact(skill) ? "read" : undefined;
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

export interface NewSkill extends Pick<OwnSkill, "source" | "off" | "folder" | "appliedStageId"> {
  text: SkillText;
  trusted?: boolean;
  writtenBy?: ChangedBy;
}

export function addOwnSkill(botId: string, { text: given, trusted, writtenBy, ...extras }: NewSkill): { skill: OwnSkill; added: boolean } | Refused {
  const text = withDistinctPaths(given), read = fromText(text);
  if ("error" in read) return read;
  return change(botId, (list) => {
    const at = Date.now(), changes: LoggedChange[] = writtenBy ? [{ id: randomUUID(), at, by: writtenBy, did: "wrote", after: read.revision }] : [];
    const placed = place(list, { ...read, ...extras, addedAt: at, changes });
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
  if (on) delete skill.off;
  else skill.off = true;
});

export const markSkillRead = (botId: string, name: string): OwnSkill | Refused => patchOwnSkill(botId, name, (skill) => {
  if (skill.warnings.length) skill.readRevision = skill.revision;
});

function swapVersion(list: List, current: OwnSkill, next: OwnSkill, change: { by: ChangedBy; did: "edited" | "rolled-back"; line?: string }): OwnSkill {
  const at = Date.now(), isSameText = next.revision === current.revision;
  const { changes, ...replaced } = current;
  list.earlier.push({ skill: { ...replaced, changes: [] }, at });
  const swapped = { ...next, changes: isSameText ? changes : [...changes, { id: randomUUID(), at, ...change, before: current.revision, after: next.revision }] };
  list.skills = list.skills.map((one) => (one === current ? swapped : one));
  return swapped;
}

interface Replacement extends Partial<Pick<NewSkill, "source" | "appliedStageId" | "trusted">> {
  by: ChangedBy;
  line?: string;
}

export function replaceOwnSkill(botId: string, name: string, given: SkillText, { by, line, trusted, ...extras }: Replacement): OwnSkill | Refused {
  return change(botId, (list) => {
    const skill = list.skills.find((one) => one.name === name);
    if (!skill) return missing(name);
    const text = withDistinctPaths(given), read = fromText(text);
    if ("error" in read) return read;
    if (read.name !== name) return { error: `The skill is named "${read.name}", not "${name}".` };
    keepSkillFiles(read, text);
    const { personOnly: _personOnly, license: _license, compatibility: _compatibility, appliedStageId: _stage, ...kept } = skill;
    return swapVersion(list, skill, { ...kept, ...read, ...readMark(trusted, read), ...extras }, { by, did: "edited", ...(line ? { line } : {}) });
  });
}

const withLineEndsOf = (before: string, text: string) => (before.includes("\r\n") ? text.replace(/\r?\n/g, "\r\n") : text);

export function editOwnSkillFile(botId: string, name: string, path: string, text: string, by: ChangedBy): OwnSkill | Refused {
  const skill = ownSkill(botId, name);
  if (!skill) return missing(name);
  const held = ownSkillText(botId, name);
  if (!held) return { error: "This skill's text can't be read right now, so nothing was changed." };
  const before = path === "SKILL.md" ? held.skillMd : held.files.find((file) => file.path === path)?.content;
  if (before === undefined) return { error: `"${name}" has no file "${path}".` };
  const content = withLineEndsOf(before, text);
  const edited = path === "SKILL.md" ? { ...held, skillMd: content } : { ...held, files: held.files.map((file) => (file.path === path ? { ...file, content } : file)) };
  return replaceOwnSkill(botId, name, edited, { by, trusted: by === "person" && !waitsFor(skill) });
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

function earlierVersion({ earlier }: List, name: string, revision: string): OwnSkill | Refused {
  const before = earlier.findLast(({ skill }) => skill.name === name && skill.revision === revision)?.skill;
  return before && filesIntact(before) ? before : { error: "The earlier text is no longer kept, so this can't be undone." };
}
const removedToPutBack = (list: List, name: string, revision: string): OwnSkill | Refused =>
  (list.skills.some((one) => one.name === name) ? { error: UNDO_STALE } : earlierVersion(list, name, revision));

export function whyNotPutBack(botId: string, name: string, revision: string): Refused | null {
  const removed = removedToPutBack(loadOrNone(botId), name, revision);
  return "error" in removed ? removed : null;
}

export function putBackOwnSkill(botId: string, name: string, revision: string): OwnSkill | Refused {
  return change(botId, (list) => {
    const removed = removedToPutBack(list, name, revision);
    if (!("error" in removed)) list.skills.push(removed);
    return removed;
  });
}

export function returnOwnSkillTo(botId: string, name: string, revision: string, now: { revision: string }, by: ChangedBy): OwnSkill | Refused {
  return change(botId, (list) => {
    const current = list.skills.find((one) => one.name === name);
    if (current?.revision !== now.revision) return { error: UNDO_STALE };
    const earlier = earlierVersion(list, name, revision);
    return "error" in earlier ? earlier : swapVersion(list, current, { ...earlier, off: current.off }, { by, did: "rolled-back" });
  });
}

export function rollBackOwnSkill(botId: string, name: string, changeId: string, by: ChangedBy): OwnSkill | Refused {
  const skill = ownSkill(botId, name);
  if (!skill) return missing(name);
  const undone = skill.changes.find((one) => one.id === changeId);
  if (!undone) return { error: "That change is no longer kept, so it can't be rolled back." };
  if (undone.did === "wrote") return { error: "Nothing comes before the first version. Remove the skill instead." };
  return returnOwnSkillTo(botId, name, undone.before, skill, by);
}

const isKept = ({ at }: { at: number }, now = Date.now()) => now - at < KEEP_EARLIER_MS;
export const keptChanges = (skill: OwnSkill): readonly LoggedChange[] => skill.changes.filter((one) => isKept(one));

const contentsOf = ({ skillMd, files }: SkillText) => new Map([["SKILL.md", skillMd], ...files.map((file) => [file.path, file.content] as const)]);

export function ownSkillChanges(botId: string, name: string): SkillChange[] | null {
  const skill = ownSkill(botId, name);
  if (!skill) return null;
  const textAt = (revision: string) => readKeptText({ name, revision });
  return keptChanges(skill).toReversed().map((one) => {
    const { id, at, by, did } = one, after = textAt(one.after), before = one.did === "wrote" ? { skillMd: "", files: [] } : textAt(one.before);
    const listed = { id, at, by, did, ...(one.did !== "wrote" && one.line ? { line: one.line } : {}), canRollBack: one.did !== "wrote" && before !== null && one.before !== skill.revision };
    if (!before || !after) return { ...listed, files: null };
    const was = contentsOf(before), is = contentsOf(after);
    const files = [...new Set([...was.keys(), ...is.keys()])].map((path) => ({ path, before: was.get(path) ?? "", after: is.get(path) ?? "" }));
    return { ...listed, files: files.filter((file) => file.before !== file.after) };
  });
}

export const skillTextSchema = z.object({ skillMd: z.string(), files: z.array(z.object({ path: z.string().refine(validRelative), content: z.string(), executable: z.boolean() })) });
const earlierSkillSchema = z.object({ skill: ownSkillSchema, at: z.number(), text: skillTextSchema });
export const carriedSkillSchema = ownSkillSchema.extend({ text: skillTextSchema, earlier: z.array(earlierSkillSchema) });
export type CarriedSkill = z.infer<typeof carriedSkillSchema>;

function carriedText(skill: { name: string; revision: string }): z.infer<typeof skillTextSchema> | null {
  const text = readKeptText(skill);
  return text && { skillMd: text.skillMd, files: [...text.files] };
}

function versionsBeforeChanges(skill: OwnSkill, earlier: List["earlier"]): CarriedSkill["earlier"] {
  const revisions = new Set(keptChanges(skill).flatMap((one) => (one.did === "wrote" ? [] : [one.before])));
  const versions = new Map(earlier.filter((one) => one.skill.name === skill.name && revisions.has(one.skill.revision)).map((one) => [one.skill.revision, one]));
  return [...versions.values()].flatMap((one) => {
    const text = carriedText(one.skill);
    return text ? [{ ...one, text }] : [];
  });
}

export function carriedSkills(botId: string): CarriedSkill[] {
  const { skills, earlier } = loadOrNone(botId);
  return skills.flatMap((skill) => {
    const text = carriedText(skill);
    return text ? [{ ...skill, text, earlier: versionsBeforeChanges(skill, earlier) }] : [];
  });
}

export function takeInSkills(botId: string, carried: readonly CarriedSkill[]): void {
  const taken = change(botId, (list) => {
    for (const { text, earlier, ...skill } of carried) {
      const { skill: placed } = place(list, skill);
      const listed = new Set(placed.changes.map(({ id }) => id));
      placed.changes = [...placed.changes, ...skill.changes.filter(({ id }) => !listed.has(id))].sort((a, b) => a.at - b.at);
      keepSkillFiles(placed, text);
      for (const { text: earlierText, ...before } of earlier) {
        const version = { ...before, skill: { ...before.skill, name: placed.name } };
        keepSkillFiles(version.skill, earlierText);
        const isKeptHere = list.earlier.some((one) => one.at === version.at && one.skill.name === placed.name && one.skill.revision === version.skill.revision);
        if (!isKeptHere) list.earlier.push(version);
      }
    }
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
    list.earlier = list.earlier.filter((one) => one.skill.folder || isKept(one, now));
    for (const skill of list.skills) skill.changes = skill.changes.filter((one) => isKept(one, now));
    return [...list.skills, ...list.earlier.map((one) => one.skill)];
  }));
  const everyListRead = kept.every((skills) => !isRefused(skills));
  if (everyListRead) dropFilesExcept(kept.flatMap((skills) => (isRefused(skills) ? [] : skills)));
}
