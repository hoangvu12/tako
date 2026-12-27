import { fetchSkillFromSource, type FetchedSkill } from "../skill-fetch.ts";
import { addOwnSkill, switchOwnSkill, type NewSkill, type OwnSkill } from "./own-skills.ts";

function newSkill({ source, files }: FetchedSkill): NewSkill {
  const skillMd = files.find((file) => file.path === "SKILL.md")?.content ?? "";
  const beside = files.filter((file) => file.path !== "SKILL.md" && file.content);
  return { text: { skillMd, files: beside.map((file) => ({ ...file, executable: false })) }, source };
}

export async function skillsFromLink(link: string): Promise<NewSkill[] | { error: string }> {
  const fetched = await fetchSkillFromSource(link);
  return "error" in fetched ? fetched : fetched.skills.map(newSkill);
}

export async function addSkillsFromLink(botId: string, link: string): Promise<{ skills: OwnSkill[]; errors: string[] } | { error: string }> {
  const found = await skillsFromLink(link);
  if ("error" in found) return found;
  const placed = found.map((skill) => {
    const one = addOwnSkill(botId, skill);
    return "error" in one || one.added ? one : switchOwnSkill(botId, one.skill.name, true);
  });
  const skills = placed.flatMap((one) => ("error" in one ? [] : "skill" in one ? [one.skill] : [one])), errors = placed.flatMap((one) => ("error" in one ? [one.error] : []));
  return skills.length ? { skills, errors } : { error: errors.join("; ") || "nothing importable found" };
}
