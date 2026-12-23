import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import type { AppSkillWire } from "../../../packages/shared/app-skills.ts";
import { isSkillName, parseSkillMd, readSkillFrontmatter, SKILL_FILE_MAX_BYTES, SKILL_NAME_MAX, withSkillName } from "../../../packages/shared/skill-md.ts";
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
  /** "folder": a bot's own workspace, its path inside the data folder. */
  app: z.enum(["claudeCode", "codex", "gemini", "windsurf", "openhands", "pi", "folder"]),
  path: z.string(),
  /** The revision the original's text gave when it was last taken in. */
  revision: hash,
});
export type SkillOrigin = z.infer<typeof originSchema>;

/** What tells a skill of this AI app apart from another of its name. */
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
  personOnly: z.literal(true).optional(),
  license: z.string().optional(),
  compatibility: z.string().optional(),
  warnings: z.array(z.string()),
  /** The flagged revision a person has read. */
  readRevision: hash.optional(),
  foundBy: z.string().optional(),
  origin: originSchema.optional(),
  /** The bot's saved change that made this revision, so a restart before its card settled does not apply it twice. */
  stageId: z.string().optional(),
  package: packageStampSchema.optional(),
});
export type AppSkill = z.infer<typeof appSkillSchema>;

/** `earlier`: what an update replaced or a removal took out, so Undo can put it back. */
const listSchema = z.object({
  version: z.literal(1),
  skills: z.array(appSkillSchema),
  earlier: z.array(z.object({ skill: appSkillSchema, at: z.number() })),
  /** The skills kept in other places before this list are in it, and the bots' switches set. */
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

/** A list that cannot be read is never replaced by a new one. */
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

/** As the list was saved; throws when it cannot be read. */
export const savedAppSkills = (): AppSkill[] => load().skills;
export const appSkills = (): AppSkill[] => loadOrNone().skills.sort((a, b) => a.name.localeCompare(b.name));
export const appSkill = (idOrName: string): AppSkill | undefined =>
  loadOrNone().skills.find((skill) => skill.id === idOrName || skill.name === idOrName || skill.aliases?.includes(idOrName));

/** Every skill the list has or lately had. */
export const appSkillsEver = (): AppSkill[] => {
  const { skills, earlier } = loadOrNone();
  return [...skills, ...earlier.map((one) => one.skill)];
};

export const CHANGED_OUTSIDE = "Its files were changed outside the app, so no bot uses it. Import it again, or remove it.";

export const waitsFor = (skill: AppSkill): AppSkillWire["waiting"] =>
  !filesHere(skill) ? "files" : (skill.warnings.length && skill.readRevision !== skill.revision) || !filesIntact(skill) ? "read" : skill.foundBy ? "ask" : undefined;

export function appSkillWire(skill: AppSkill): AppSkillWire {
  const { id, aliases, name, description, everyBot, personOnly, source, addedAt } = skill;
  const waiting = waitsFor(skill);
  return {
    id, name, description, source, addedAt,
    warnings: waiting === "files" || filesIntact(skill) ? skill.warnings : [CHANGED_OUTSIDE],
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

/** The same skill under another name: engines read the name from its frontmatter. */
export const namedSkillText = (text: SkillText, name: string): SkillText =>
  ({ ...text, skillMd: withSkillName(text.skillMd, name) });

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, "");
const suffixed = (name: string, suffix: string) => `${name.slice(0, SKILL_NAME_MAX - suffix.length - 1).replace(/-+$/, "")}-${suffix}`;

/** Put in the list, or found there with the same text. Another text under a taken name comes in as `<name>-<from>`, so
 * both stay. */
function place(skills: AppSkill[], skill: AppSkill, from: string): { skill: AppSkill; added: boolean } {
  const taken = (name: string) => skills.some((one) => one.name === name);
  const same = skills.filter((one) => one.revision === skill.revision);
  const held = same.find((one) => one.name === skill.name) ?? (taken(skill.name) ? same[0] : undefined);
  if (held) {
    const others = [skill.id, ...(skill.aliases ?? [])].filter((id) => id && id !== held.id && !held.aliases?.includes(id));
    if (others.length) held.aliases = [...(held.aliases ?? []), ...others];
    if (skill.origin) held.origin ??= skill.origin;
    return { skill: held, added: false };
  }
  let name = skill.name;
  for (let attempt = 1, suffix = slug(from) || "2"; taken(name); attempt += 1) name = suffixed(skill.name, attempt === 1 ? suffix : `${suffix}-${attempt}`);
  skills.push(skill = { ...skill, name });
  return { skill, added: true };
}

export interface NewSkill extends Partial<Pick<AppSkill, "everyBot" | "foundBy" | "stageId" | "package">> {
  text: SkillText;
  /** A person has read this text, so its warnings keep it from no bot. */
  read?: boolean;
  source: string;
  /** What tells it apart when the name is taken: the AI app, bot or device it came from. */
  from: string;
  origin?: Omit<SkillOrigin, "revision">;
}

const readMark = (read: boolean | undefined, text: Pick<AppSkill, "warnings" | "revision">) => (read && text.warnings.length ? { readRevision: text.revision } : {});

export function addAppSkill({ text: given, source, from, origin, read: wasRead, ...extras }: NewSkill): { skill: AppSkill; added: boolean } | Refused {
  const text = withDistinctPaths(given), read = fromText(text);
  if ("error" in read) return read;
  return change((list) => {
    const now = Date.now();
    const placed = place(list.skills, { ...read, ...extras, id: "", source, addedAt: now, changedAt: now, ...(origin ? { origin: { ...origin, revision: read.revision } } : {}) }, from);
    if (placed.added) placed.skill.id = randomUUID().replaceAll("-", "").slice(0, 16);
    Object.assign(placed.skill, readMark(wasRead, placed.skill));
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

export const setEveryBot = (id: string, everyBot: boolean): AppSkill | Refused => patchAppSkill(id, (skill) => {
  if (everyBot) skill.everyBot = true;
  else delete skill.everyBot;
});

/** The person read the flagged text, or asked for a skill a bot had found by itself. */
export const clearWait = (id: string, how: "read" | "ask"): AppSkill | Refused => patchAppSkill(id, (skill) => {
  if (how === "read" && skill.warnings.length) skill.readRevision = skill.revision;
  delete skill.foundBy;
});

/** Another text for the same skill; every switch stays. */
export function replaceAppSkill(id: string, given: SkillText, { read: wasRead, origin, ...extras }: Partial<Pick<NewSkill, "source" | "stageId" | "origin" | "read">> = {}): AppSkill | Refused {
  return change((list) => {
    const skill = list.skills.find((one) => one.id === id);
    if (!skill) return missing(id);
    const text = withDistinctPaths(given), read = fromText(text);
    if ("error" in read) return read;
    if (read.name !== skill.name) return { error: `The skill is named "${read.name}", not "${skill.name}".` };
    keepSkillFiles(read, text);
    const now = Date.now();
    list.earlier.push({ skill: { ...skill }, at: now });
    for (const key of ["personOnly", "license", "compatibility", "stageId"] as const) delete skill[key];
    return Object.assign(skill, read, readMark(wasRead, read), extras, origin ? { origin: { ...origin, revision: read.revision } } : {}, { changedAt: now });
  });
}

/** The switches stay on the bots, so Undo brings the skill back with all of them. */
export function removeAppSkill(id: string): AppSkill | Refused {
  return change((list) => {
    const at = list.skills.findIndex((one) => one.id === id);
    if (at < 0) return missing(id);
    const [skill] = list.skills.splice(at, 1);
    list.earlier.push({ skill: skill!, at: Date.now() });
    return skill!;
  });
}

/** Back to the text and place a skill had, unless it changed since. */
export function putBackAppSkill(id: string, revision: string, now: { revision: string } | "removed"): AppSkill | Refused {
  return change((list) => {
    const current = list.skills.findIndex((one) => one.id === id);
    if (now === "removed" ? current >= 0 : list.skills[current]?.revision !== now.revision) return { error: UNDO_STALE };
    const earlier = list.earlier.findLast((one) => one.skill.id === id && one.skill.revision === revision)?.skill;
    if (!earlier || !filesIntact(earlier)) return { error: "The earlier text is no longer kept, so this can't be undone." };
    if (current < 0 && list.skills.some((one) => one.name === earlier.name)) return { error: `Another skill is named "${earlier.name}" now, so this can't be undone.` };
    const back = { ...earlier, changedAt: Date.now() };
    if (current >= 0 && list.skills[current]!.everyBot) back.everyBot = true;
    else if (current >= 0) delete back.everyBot;
    list.skills.splice(current < 0 ? list.skills.length : current, current < 0 ? 0 : 1, back);
    return back;
  });
}

export const skillTextSchema = z.object({ skillMd: z.string(), files: z.array(z.object({ path: z.string().refine(validRelative), content: z.string(), executable: z.boolean() })) });
/** A skill as another device takes it in; without its text when the copy here is no longer what the list says. */
export const carriedSkillSchema = appSkillSchema.extend({ text: skillTextSchema.optional() });
export type CarriedSkill = z.infer<typeof carriedSkillSchema>;

export function carriedSkill(skill: AppSkill): CarriedSkill {
  const text = readKeptText(skill);
  return text ? { ...skill, text: { skillMd: text.skillMd, files: [...text.files] } } : skill;
}

/** A skill a bot brings along from another device: the one this list has already, or added to it. */
export function takeInSkill({ text, everyBot: _everyBotThere, ...skill }: CarriedSkill, from: string): AppSkill | Refused {
  return change((list) => {
    const here = list.skills.find((one) => one.id === skill.id || one.aliases?.includes(skill.id));
    if (here) return here;
    if (!text) return { error: CHANGED_OUTSIDE };
    const placed = place(list.skills, skill, from).skill;
    keepSkillFiles(placed, text);
    return placed;
  });
}

/** Several devices' skills as one list: the first to hold a name keeps it. */
export function withNamesApart(skills: ReadonlyArray<{ skill: AppSkill; from: string }>): AppSkill[] {
  const list: AppSkill[] = [];
  for (const { skill, from } of skills) place(list, { ...skill }, from);
  return list;
}

/** The list as another device holds it, in place of this one. The files of a skill new here follow. */
export const takeAppSkills = (skills: readonly AppSkill[]): AppSkill[] | Refused => change((list) => {
  const kept = new Set(skills.map((skill) => skill.id)), now = Date.now();
  list.earlier.push(...list.skills.filter((skill) => !kept.has(skill.id)).map((skill) => ({ skill, at: now })));
  return list.skills = [...skills];
});

export function forgetEarlierSkills(now = Date.now()): void {
  const kept = change((list) => {
    list.earlier = list.earlier.filter(({ skill: { origin }, at }) => now - at < KEEP_EARLIER_MS || (origin?.app === "folder" && existsSync(join(DATA_DIR, origin.path))));
    return { revisions: [...list.skills, ...list.earlier.map((one) => one.skill)] };
  });
  if (!("error" in kept)) dropFilesExcept(kept.revisions);
}
