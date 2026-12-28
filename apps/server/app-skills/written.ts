import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import type { ChangedBy } from "../../../packages/shared/app-skills.ts";
import { isSkillName, parseSkillMd, scanSkillText } from "../../../packages/shared/skill-md.ts";
import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";
import { DATA_DIR } from "../config.ts";
import { redactSecretsInText } from "../redact.ts";
import { LEARN_SOURCE_PREFIX } from "../skill-learn.ts";
import { addOwnSkill, hash, inUse, ownSkill, ownSkills, ownSkillText, removeOwnSkill, replaceOwnSkill, returnOwnSkillTo, type OwnSkill } from "./own-skills.ts";
import { sha256Hex, type SkillText } from "./files.ts";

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

const stagedSchema = z.object({
  id: z.string(),
  action: z.enum(["create", "update"]),
  name: z.string().refine(isSkillName),
  gist: z.string(),
  line: z.string().optional(),
  source: z.string(),
  files: z.array(z.object({ path: z.string(), content: z.string() })),
  sha256: hash,
  referencesSha256: hash.optional(),
  warnings: z.array(z.string()),
  createdAt: z.string(),
  baseRevision: hash.optional(),
});
export type StagedSkillWrite = z.infer<typeof stagedSchema>;
const stagedFile = z.object({ writes: z.record(z.string(), stagedSchema) });

const stagedPath = (botId: string) => join(DATA_DIR, "skill-state", botId, "staged.json");
const isAsStaged = ({ files, ...staged }: StagedSkillWrite) =>
  files[0]?.path === "SKILL.md" && sha256Hex(files[0].content) === staged.sha256 && skillReferencesSha256(files) === staged.referencesSha256;
const readStaged = (botId: string): Record<string, StagedSkillWrite> =>
  Object.fromEntries(Object.entries(readSavedStateOrEmpty(stagedPath(botId), stagedFile, { writes: {} }).writes).filter(([, staged]) => isAsStaged(staged)));
function writeStaged(botId: string, writes: Record<string, StagedSkillWrite>): void {
  mkdirSync(dirname(stagedPath(botId)), { recursive: true, mode: 0o700 });
  writeFileAtomic(stagedPath(botId), `${JSON.stringify({ writes }, null, 2)}\n`, { mode: 0o600 });
}

const byPath = (a: WrittenFile, b: WrittenFile) => (a.path < b.path ? -1 : 1);

export function skillReferencesSha256(files: readonly WrittenFile[]): string | undefined {
  const references = files.filter((file) => file.path !== "SKILL.md").sort(byPath);
  return references.length ? sha256Hex(references.map((file) => `${file.path}\0${sha256Hex(file.content)}\n`).join("")) : undefined;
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
export const learned = (skill: Pick<OwnSkill, "source">) => skill.source.startsWith(LEARN_SOURCE_PREFIX);
export const editableByBot = (skill: OwnSkill): boolean => learned(skill) && inUse(skill);

const isReference = (file: { path: string }) => REFERENCE_PATH.test(file.path);

function botWritableFiles(botId: string, name: string): WrittenFile[] | null {
  const text = ownSkillText(botId, name);
  return text && [{ path: "SKILL.md", content: text.skillMd }, ...text.files.filter(isReference).map(({ path, content }) => ({ path, content }))];
}

export function stageSkillWrite(botId: string, input: {
  action: StagedSkillAction;
  targetName?: string;
  files: readonly WrittenFile[];
  gist?: string;
  source?: string;
  namedByPerson?: boolean;
}): StagedSkillWrite | { error: string } {
  const given = input.files.map((file) => ({ path: file.path, content: redactSecretsInText(file.content) }));
  const skillMd = given.find((file) => file.path === "SKILL.md")?.content;
  if (skillMd === undefined) return { error: "learned skills must contain exactly one SKILL.md" };
  const target = input.targetName?.trim() ?? "";
  const current = input.action === "update" ? botWritableFiles(botId, target) : null;
  if (tooLarge(skillMd) && Buffer.byteLength(skillMd, "utf8") > Buffer.byteLength(current?.[0]!.content ?? "", "utf8") * 1.25) {
    const was = current ? `, the current version is ${formatKb(current[0]!.content)}` : "";
    return { error: `learned SKILL.md files must be at most ${LIMIT}; this SKILL.md is ${formatKb(skillMd)}${was}. ${REFERENCES_ADVICE}` };
  }
  const parsed = parseSkillMd(skillMd);
  if ("error" in parsed) return parsed;

  const removed = given.filter((file) => file.path !== "SKILL.md" && !file.content.trim()).map((file) => file.path);
  const written = given.filter((file) => file.path !== "SKILL.md" && file.content.trim());
  const held = ownSkill(botId, parsed.name);
  let kept: WrittenFile[] = [];
  if (input.action === "create") {
    if (removed.length) return { error: `empty reference content removes a file only on update; give ${removed[0]} its content` };
    if (held) return { error: `you already have a skill named "${parsed.name}": choose a different name` };
  } else {
    if (!isSkillName(target)) return { error: "skill_name is required for updates and must be a valid existing skill name" };
    if (parsed.name !== target) return { error: `updated SKILL.md name must remain "${target}"` };
    if (!held || (!input.namedByPerson && !inUse(held))) return { error: `you have no skill named "${target}": create it instead` };
    if (!learned(held) && !input.namedByPerson) return { error: `no bot wrote skill "${target}", so it changes only when the person asks for it by name: ask them whether to change ${target}` };
    if (!current) return { error: "the stored skill's files changed outside the app: ask the person to remove it before proposing an update" };
    const missing = removed.find((path) => !current.some((file) => file.path === path));
    if (missing) return { error: `cannot remove ${missing}: the skill has no such reference file` };
    kept = current.filter((file) => file.path !== "SKILL.md" && !removed.includes(file.path) && !written.some((one) => one.path === file.path));
  }
  const references = [...kept, ...written].sort(byPath);
  const refused = referenceError(references, Math.max(MAX_SKILL_REFERENCES, (current?.length ?? 1) - 1));
  if (refused) return { error: refused };
  const files = [{ path: "SKILL.md", content: skillMd }, ...references];
  const digest = skillReferencesSha256(files);
  if (current && current[0]!.content === skillMd && skillReferencesSha256(current) === digest) return { error: `skill "${target}" already matches the proposed SKILL.md` };

  const writes = Object.fromEntries(Object.entries(readStaged(botId)).filter(([id]) => !appliedBy(botId, id)));
  if (Object.keys(writes).length >= MAX_STAGED_SKILLS) return { error: `confirm or reject an existing staged skill first (max ${MAX_STAGED_SKILLS})` };
  if (Object.values(writes).some((one) => one.name === parsed.name)) return { error: `a learned skill named "${parsed.name}" is already waiting for confirmation` };
  const line = redactSecretsInText(input.gist ?? "").replace(/\s+/g, " ").trim().slice(0, STAGED_GIST_MAX);
  const staged: StagedSkillWrite = {
    id: randomUUID(),
    action: input.action,
    name: parsed.name,
    gist: line || parsed.description.slice(0, STAGED_GIST_MAX),
    ...(line ? { line } : {}),
    source: redactSecretsInText(input.source?.trim() || `${LEARN_SOURCE_PREFIX}${parsed.name}`),
    files,
    sha256: sha256Hex(skillMd),
    ...(digest ? { referencesSha256: digest } : {}),
    warnings: [...scanSkillText(skillMd), ...references.flatMap((file) => scanSkillText(file.content).map((warning) => `${file.path}: ${warning}`))],
    createdAt: new Date().toISOString(),
    ...(input.action === "update" ? { baseRevision: held!.revision } : {}),
  };
  writeStaged(botId, { ...writes, [staged.id]: staged });
  return staged;
}

const appliedBy = (botId: string, stageId: string) => ownSkills(botId).find((skill) => skill.appliedStageId === stageId);

export const listStagedSkillWrites = (botId: string): StagedSkillWrite[] =>
  Object.values(readStaged(botId)).filter((staged) => !appliedBy(botId, staged.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export const getStagedSkillWrite = (botId: string, id: string): StagedSkillWrite | null => readStaged(botId)[id] ?? null;

function dropStaged(botId: string, id: string): void {
  const { [id]: _dropped, ...writes } = readStaged(botId);
  writeStaged(botId, writes);
}

export function rejectStagedSkillWrite(botId: string, id: string): { rejected: true } | { applied: true } | { error: string } {
  const applied = Boolean(appliedBy(botId, id));
  if (!getStagedSkillWrite(botId, id) && !applied) return { error: "no such staged skill" };
  dropStaged(botId, id);
  return applied ? { applied: true } : { rejected: true };
}

export function applyStagedSkillWrite(botId: string, id: string, settleCard?: () => void): OwnSkill | { error: string } {
  const staged = getStagedSkillWrite(botId, id), before = appliedBy(botId, id);
  if (!staged) return before ?? { error: "no such staged skill" };
  const text = { skillMd: staged.files[0]!.content, files: asSkillFiles(staged.files.slice(1)) };
  const applied = before ?? (staged.action === "create" ? createWritten(botId, staged, text) : updateWritten(botId, staged, text));
  if ("error" in applied) return applied;
  settleCard?.();
  dropStaged(botId, id);
  return applied;
}

function createWritten(botId: string, staged: StagedSkillWrite, text: SkillText): OwnSkill | { error: string } {
  if (ownSkill(botId, staged.name)) return { error: `you already have a skill named "${staged.name}": choose a different name` };
  const added = addOwnSkill(botId, { text, source: staged.source, appliedStageId: staged.id, trusted: true, writtenBy: { botId } });
  return "error" in added ? added : added.skill;
}

function updateWritten(botId: string, staged: StagedSkillWrite, text: SkillText): OwnSkill | { error: string } {
  const held = ownSkill(botId, staged.name);
  if (!held || held.revision !== staged.baseRevision) return { error: "the installed skill changed after this update was proposed: review a fresh update" };
  const others = ownSkillText(botId, held.name)?.files.filter((file) => !isReference(file)) ?? [];
  return replaceOwnSkill(botId, held.name, { skillMd: text.skillMd, files: [...text.files, ...others] }, { ...(learned(held) ? { source: staged.source } : {}), appliedStageId: staged.id, trusted: true, by: { botId }, ...(staged.line ? { line: staged.line } : {}) });
}

export function undoSkillWrite(botId: string, write: { stagedId: string; action: StagedSkillAction; previous?: { revision: string } }, by: ChangedBy): OwnSkill | { error: string } | null {
  const held = appliedBy(botId, write.stagedId);
  if (!held) return null;
  if (write.action === "create") return removeOwnSkill(botId, held.name);
  if (!write.previous) return { error: "This change can't be undone here." };
  return returnOwnSkillTo(botId, held.name, write.previous.revision, held, by);
}
