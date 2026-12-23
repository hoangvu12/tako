import { createHash, randomUUID } from "node:crypto";

import { redactSecretsInText } from "./redact.ts";
import { appSkill, appSkillText } from "./app-skills/list.ts";
import type { WrittenFile } from "./app-skills/written.ts";
import type { SkillRequestCardData } from "../../packages/shared/skill-request.ts";
import type { SkillsChange } from "../../packages/shared/skills-change.ts";
import type { OptionCardData } from "../../packages/shared/wire.ts";

export function skillCardCopy(staged: {
  action: "create" | "update";
  name: string;
  gist: string;
  warnings: string[];
  files?: Array<{ path: string }>;
}): { title: string; subtitle: string; tool: string } {
  const warnings = staged.warnings.length ? `\n\nWarnings:\n- ${staged.warnings.join("\n- ")}` : "";
  const references = (staged.files ?? []).filter((file) => file.path !== "SKILL.md").length;
  const referenceNote = references ? ` It keeps ${references} reference file${references === 1 ? "" : "s"} the bot reads when needed.` : "";
  return {
    title: staged.action === "create"
      ? `Enable skill "${staged.name}"?`
      : `Update skill "${staged.name}"?`,
    subtitle: `${staged.gist || staged.name}\n\nAdds one line to the prompt index; the body is read only when used.${referenceNote}${warnings}`,
    tool: "stage_skill",
  };
}

/** The installed version an update replaces, for Undo; undefined when it cannot be restored exactly. */
export function previousSkillVersion(staged: { action: "create" | "update"; name: string }): SkillRequestCardData["previous"] {
  const skill = staged.action === "update" ? appSkill(staged.name) : undefined, text = skill && appSkillText(skill.id);
  return text ? { preview: text.skillMd, source: skill.source, revision: skill.revision } : undefined;
}

export function skillRequestReferences(staged: { files: WrittenFile[]; referencesSha256?: string }): Pick<SkillRequestCardData, "references" | "referencesSha256"> {
  if (!staged.referencesSha256) return {};
  return { references: staged.files.filter((file) => file.path !== "SKILL.md"), referencesSha256: staged.referencesSha256 };
}

const DID: Record<SkillsChange["did"], string> = { import: "Imported", add: "Added", update: "Updated", enable: "Switched on", disable: "Switched off", remove: "Removed" };

/** The chat's line for a change made with manage_bot_skills. Its words here are for clients that do not know it yet. */
export function skillsChangeCard(change: SkillsChange): OptionCardData {
  const { did, skills, bots } = change, whom = bots === "everyone" ? " for every bot" : bots?.length ? ` for ${bots.join(", ")}` : "";
  return { title: `${DID[did]} ${skills.length > 1 ? `${skills.length} skills` : `skill ${skills[0]}`}${whom}`, subtitle: skills.join(", "), options: [], answered: "allow", autoApplied: true, requestId: randomUUID(), tool: "manage_bot_skills", skillsChange: change };
}

export function parseSkillManageReferences(value: unknown): WrittenFile[] | { error: string } {
  const references = value === undefined ? [] : value;
  const valid = Array.isArray(references) && references.every((file): file is WrittenFile =>
    Boolean(file) && typeof file === "object" && typeof (file as { path?: unknown }).path === "string" &&
    typeof (file as { content?: unknown }).content === "string");
  if (!valid) return { error: 'references must be a list of { path: "references/<topic>.md", content } objects' };
  return references.map((file) => ({ path: file.path.trim(), content: file.content }));
}

/** Any scrub change to the SKILL.md or a reference drops sha256, so the card is deny-only and never approves bytes it did not show. */
export function scrubbedSkillRequest(request: SkillRequestCardData): SkillRequestCardData {
  const originalPreview = request.preview;
  const preview = originalPreview === undefined ? undefined : redactSecretsInText(originalPreview);
  const previewSha256 = preview !== undefined && preview === originalPreview
    ? createHash("sha256").update(preview).digest("hex")
    : undefined;
  const references = request.references?.map((file) => ({ path: redactSecretsInText(file.path), content: redactSecretsInText(file.content) }));
  const referencesUnchanged = (references ?? []).every((file, index) =>
    file.path === request.references![index]!.path && file.content === request.references![index]!.content);
  const sha256 = request.sha256 !== undefined && request.sha256 === previewSha256 && referencesUnchanged ? request.sha256 : undefined;
  return {
    ...request,
    gist: redactSecretsInText(request.gist),
    source: request.source === undefined ? undefined : redactSecretsInText(request.source),
    preview,
    sha256,
    ...(references ? { references } : {}),
    warnings: request.warnings.map((warning) => redactSecretsInText(warning)),
  };
}
