import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import { switchedOn, withSwitch, type SkillSwitches } from "../../../packages/shared/app-skills.ts";
import { isSkillName, parseSkillMd, scanSkillText } from "../../../packages/shared/skill-md.ts";
import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";
import { DATA_DIR } from "../config.ts";
import { redactSecretsInText } from "../redact.ts";
import { LEARN_SOURCE_PREFIX } from "../skill-learn.ts";
import { addAppSkill, appSkill, appSkills, appSkillText, appSkillWire, putBackAppSkill, removeAppSkill, replaceAppSkill, type AppSkill } from "./list.ts";
import type { SkillText } from "./files.ts";

export const MAX_STAGED_SKILLS = 20;
export const STAGED_GIST_MAX = 240;
export const STAGED_SKILL_FILE_MAX_BYTES = 32 * 1024;
const MAX_SKILL_REFERENCES = 8;
const REFERENCE_PATH = /^references\/[a-z0-9][a-z0-9-]{0,63}\.md$/;
const REFERENCES_ADVICE =
  "Keep SKILL.md to the core steps and move detail (long rule lists, examples, lookup tables) into " +
  "references/<topic>.md files inside the skill, pass them as skill_manage references, then link each one " +
  "from SKILL.md, for example \"For edge cases, read references/<topic>.md.\"";

export type WrittenFile = { path: string; content: string };
export type StagedSkillAction = "create" | "update";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const stagedSchema = z.object({
  id: z.string(),
  action: z.enum(["create", "update"]),
  name: z.string().refine(isSkillName),
  gist: z.string(),
  source: z.string(),
  files: z.array(z.object({ path: z.string(), content: z.string() })),
  sha256: hash,
  referencesSha256: hash.optional(),
  warnings: z.array(z.string()),
  createdAt: z.string(),
  /** An update is refused once the skill changed after it was proposed. */
  baseRevision: hash.optional(),
});
export type StagedSkillWrite = z.infer<typeof stagedSchema>;
const stagedFile = z.object({ writes: z.record(z.string(), stagedSchema) });

const stagedPath = (botId: string) => join(DATA_DIR, "skill-state", botId, "staged.json");
/** One whose files are no longer the ones it was staged with is not there: a card shows and approves those only. */
const readStaged = (botId: string): Record<string, StagedSkillWrite> =>
  Object.fromEntries(Object.entries(readSavedStateOrEmpty(stagedPath(botId), stagedFile, { writes: {} }).writes)
    .filter(([, { files, ...staged }]) => files[0]?.path === "SKILL.md" && sha256(files[0].content) === staged.sha256 && skillReferencesSha256(files) === staged.referencesSha256));
function writeStaged(botId: string, writes: Record<string, StagedSkillWrite>): void {
  mkdirSync(dirname(stagedPath(botId)), { recursive: true, mode: 0o700 });
  writeFileAtomic(stagedPath(botId), `${JSON.stringify({ writes }, null, 2)}\n`, { mode: 0o600 });
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const byPath = (a: WrittenFile, b: WrittenFile) => (a.path < b.path ? -1 : 1);

/** Binds a card to the exact references it showed; undefined when there are none. */
export function skillReferencesSha256(files: readonly WrittenFile[]): string | undefined {
  const references = files.filter((file) => file.path !== "SKILL.md").sort(byPath);
  return references.length ? sha256(references.map((file) => `${file.path}\0${sha256(file.content)}\n`).join("")) : undefined;
}

const formatKb = (text: string) => `${(Buffer.byteLength(text, "utf8") / 1024).toFixed(1)}KB`;
const tooLarge = (text: string) => Buffer.byteLength(text, "utf8") > STAGED_SKILL_FILE_MAX_BYTES;
const LIMIT = `${STAGED_SKILL_FILE_MAX_BYTES / 1024}KB`;

function referenceError(references: readonly WrittenFile[], most: number): string | null {
  for (const file of references) {
    if (!isReference(file)) return `learned skill files must be SKILL.md or references/<topic>.md (lowercase letters, digits, and hyphens), not "${file.path}"`;
    if (tooLarge(file.content)) return `${file.path} must be at most ${LIMIT}; it is ${formatKb(file.content)}. Split it into more references/<topic>.md files.`;
  }
  if (new Set(references.map((file) => file.path)).size !== references.length) return "each references/<topic>.md file may appear only once";
  if (references.length > most) return `a learned skill may have at most ${most} references/<topic>.md files; it would have ${references.length}. Merge related topics.`;
  return null;
}

const asSkillFiles = (files: readonly WrittenFile[]): SkillText["files"] => files.map((file) => ({ ...file, executable: false }));
export const learned = (skill: Pick<AppSkill, "source">) => skill.source.startsWith(LEARN_SOURCE_PREFIX);
const usedBy = (bot: SkillSwitches, skill: AppSkill) => switchedOn(bot, appSkillWire(skill));

/** A bot improves what a bot wrote, and only while it uses it itself. */
export const editableBy = (bot: SkillSwitches, skill: AppSkill): boolean => learned(skill) && usedBy(bot, skill);

const isReference = (file: { path: string }) => REFERENCE_PATH.test(file.path);

/** What a bot may write of a skill: its SKILL.md and references. Any other file of it stays as it is. */
export function writtenFiles(name: string): WrittenFile[] | null {
  const text = appSkillText(name);
  return text && [{ path: "SKILL.md", content: text.skillMd }, ...text.files.filter(isReference).map(({ path, content }) => ({ path, content }))];
}

export function stageSkillWrite(bot: SkillSwitches & { id: string }, input: {
  action: StagedSkillAction;
  targetName?: string;
  /** A reference with empty content removes that file. */
  files: readonly WrittenFile[];
  gist?: string;
  source?: string;
  /** The person named this skill for the change, so it may be one no bot wrote, or one that is off for this bot. */
  asked?: boolean;
  /** False replaces the whole reference set; by default an update keeps references it does not mention. */
  keepReferences?: boolean;
}): StagedSkillWrite | { error: string } {
  const given = input.files.map((file) => ({ path: file.path, content: redactSecretsInText(file.content) }));
  const skillMd = given.find((file) => file.path === "SKILL.md")?.content;
  if (skillMd === undefined) return { error: "learned skills must contain exactly one SKILL.md" };
  const target = input.targetName?.trim() ?? "";
  const current = input.action === "update" ? writtenFiles(target) : null;
  if (tooLarge(skillMd) && Buffer.byteLength(skillMd, "utf8") > Buffer.byteLength(current?.[0]!.content ?? "", "utf8") * 1.25) {
    const was = current ? `, the current version is ${formatKb(current[0]!.content)}` : "";
    return { error: `learned SKILL.md files must be at most ${LIMIT}; this SKILL.md is ${formatKb(skillMd)}${was}. ${REFERENCES_ADVICE}` };
  }
  const parsed = parseSkillMd(skillMd);
  if ("error" in parsed) return parsed;

  const removed = given.filter((file) => file.path !== "SKILL.md" && !file.content.trim()).map((file) => file.path);
  const written = given.filter((file) => file.path !== "SKILL.md" && file.content.trim());
  const held = appSkill(parsed.name);
  let kept: WrittenFile[] = [];
  if (input.action === "create") {
    if (removed.length) return { error: `empty reference content removes a file only on update; give ${removed[0]} its content` };
    if (held) return { error: `the app already has a skill named "${parsed.name}": choose a different name` };
  } else {
    if (!isSkillName(target)) return { error: "skill_name is required for updates and must be a valid existing skill name" };
    if (parsed.name !== target) return { error: `updated SKILL.md name must remain "${target}"` };
    if (!held || (!input.asked && !usedBy(bot, held))) return { error: `you have no skill named "${target}": create it instead` };
    if (!learned(held) && !input.asked) return { error: `no bot wrote skill "${target}", so it changes only when the person asks for it by name: ask them whether to change ${target}` };
    if (!current) return { error: "the stored skill's files changed outside the app: ask the person to remove it before proposing an update" };
    const missing = removed.find((path) => !current.some((file) => file.path === path));
    if (missing) return { error: `cannot remove ${missing}: the skill has no such reference file` };
    if (input.keepReferences !== false) kept = current.filter((file) => file.path !== "SKILL.md" && !removed.includes(file.path) && !written.some((one) => one.path === file.path));
  }
  const references = [...kept, ...written].sort(byPath);
  const refused = referenceError(references, Math.max(MAX_SKILL_REFERENCES, (current?.length ?? 1) - 1));
  if (refused) return { error: refused };
  const files = [{ path: "SKILL.md", content: skillMd }, ...references];
  const digest = skillReferencesSha256(files);
  if (current && current[0]!.content === skillMd && skillReferencesSha256(current) === digest) return { error: `skill "${target}" already matches the proposed SKILL.md` };

  const writes = Object.fromEntries(Object.entries(readStaged(bot.id)).filter(([id]) => !appliedBy(id)));
  if (Object.keys(writes).length >= MAX_STAGED_SKILLS) return { error: `confirm or reject an existing staged skill first (max ${MAX_STAGED_SKILLS})` };
  if (Object.values(writes).some((one) => one.name === parsed.name)) return { error: `a learned skill named "${parsed.name}" is already waiting for confirmation` };
  const staged: StagedSkillWrite = {
    id: randomUUID(),
    action: input.action,
    name: parsed.name,
    gist: redactSecretsInText(input.gist ?? parsed.description).replace(/\s+/g, " ").trim().slice(0, STAGED_GIST_MAX) || parsed.description.slice(0, STAGED_GIST_MAX),
    source: redactSecretsInText(input.source?.trim() || `${LEARN_SOURCE_PREFIX}${parsed.name}`),
    files,
    sha256: sha256(skillMd),
    ...(digest ? { referencesSha256: digest } : {}),
    warnings: [...scanSkillText(skillMd), ...references.flatMap((file) => scanSkillText(file.content).map((warning) => `${file.path}: ${warning}`))],
    createdAt: new Date().toISOString(),
    ...(input.action === "update" ? { baseRevision: held!.revision } : {}),
  };
  writeStaged(bot.id, { ...writes, [staged.id]: staged });
  return staged;
}

const appliedBy = (stageId: string) => appSkills().find((skill) => skill.stageId === stageId);

export const listStagedSkillWrites = (botId: string): StagedSkillWrite[] =>
  Object.values(readStaged(botId)).filter((staged) => !appliedBy(staged.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export const getStagedSkillWrite = (botId: string, id: string): StagedSkillWrite | null => readStaged(botId)[id] ?? null;

function dropStaged(botId: string, id: string): void {
  const { [id]: _dropped, ...writes } = readStaged(botId);
  writeStaged(botId, writes);
}

export function rejectStagedSkillWrite(botId: string, id: string): { rejected: true } | { applied: true } | { error: string } {
  const applied = Boolean(appliedBy(id));
  if (!getStagedSkillWrite(botId, id) && !applied) return { error: "no such staged skill" };
  dropStaged(botId, id);
  return applied ? { applied: true } : { rejected: true };
}

export type SaveSwitches = (botId: string, switches: Required<SkillSwitches>) => void;

/** `onApplied` settles the card before the stage goes; a restart between them finds the skill by its stage id. */
export function applyStagedSkillWrite(bot: SkillSwitches & { id: string }, id: string, save: SaveSwitches, onApplied?: (skill: AppSkill) => void): AppSkill | { error: string } {
  const staged = getStagedSkillWrite(bot.id, id), before = appliedBy(id);
  if (!staged) return before ?? { error: "no such staged skill" };
  const text = { skillMd: staged.files[0]!.content, files: asSkillFiles(staged.files.slice(1)) };
  const applied = before ?? (staged.action === "create" ? createWritten(bot.id, staged, text) : updateWritten(staged, text));
  if ("error" in applied) return applied;
  if (staged.action === "create") save(bot.id, withSwitch(bot, applied, true));
  onApplied?.(applied);
  dropStaged(bot.id, id);
  return applied;
}

/** The person saw the text on the card, or the turn that wrote it was allowed to apply it. */
function createWritten(botId: string, staged: StagedSkillWrite, text: SkillText): AppSkill | { error: string } {
  if (appSkill(staged.name)) return { error: `the app already has a skill named "${staged.name}": choose a different name` };
  const added = addAppSkill({ text, source: staged.source, from: botId, stageId: staged.id, read: true });
  return "error" in added ? added : added.skill;
}

function updateWritten(staged: StagedSkillWrite, text: SkillText): AppSkill | { error: string } {
  const held = appSkill(staged.name);
  if (!held || held.revision !== staged.baseRevision) return { error: "the installed skill changed after this update was proposed: review a fresh update" };
  const others = appSkillText(held.id)?.files.filter((file) => !isReference(file)) ?? [];
  return replaceAppSkill(held.id, { skillMd: text.skillMd, files: [...text.files, ...others] }, { ...(learned(held) ? { source: staged.source } : {}), stageId: staged.id, read: true });
}

/** Null once the skill changed since. `previous` has no revision on a card from before the app kept earlier texts. */
export function undoSkillWrite(write: { stagedId: string; action: StagedSkillAction; previous?: { skillMd: string; source: string; references?: readonly WrittenFile[]; revision?: string } }): AppSkill | { error: string } | null {
  const held = appliedBy(write.stagedId);
  if (!held) return null;
  if (write.action === "create") return removeAppSkill(held.id);
  if (!write.previous) return { error: "This change can't be undone here." };
  const { skillMd, source, references = [], revision } = write.previous;
  return revision ? putBackAppSkill(held.id, revision, held) : replaceAppSkill(held.id, { skillMd, files: asSkillFiles(references) }, { source, read: true });
}
