import { fetchSkillFromSource, type FetchedSkill } from "../skill-fetch.ts";
import { addAppSkill, type AppSkill, type NewSkill } from "./list.ts";

/** The repository's owner, or the site: what tells two skills of one name apart. */
const publisher = (source: string) => source.match(/github(?:usercontent)?\.com\/([^/]+)/)?.[1] ?? "link";

function newSkill({ source, files }: FetchedSkill): NewSkill {
  const skillMd = files.find((file) => file.path === "SKILL.md")?.content ?? "";
  const beside = files.filter((file) => file.path !== "SKILL.md" && file.content);
  return { text: { skillMd, files: beside.map((file) => ({ ...file, executable: false })) }, source, from: publisher(source) };
}

/** Every skill the link holds, into the app's list. */
export async function addSkillsFromLink(link: string, extras: Pick<NewSkill, "foundBy"> = {}): Promise<{ skills: AppSkill[]; errors: string[] } | { error: string }> {
  const fetched = await fetchSkillFromSource(link);
  if ("error" in fetched) return fetched;
  const added = fetched.skills.map((skill) => addAppSkill({ ...newSkill(skill), ...extras }));
  const skills = added.flatMap((one) => ("skill" in one ? [one.skill] : [])), errors = added.flatMap((one) => ("error" in one ? [one.error] : []));
  return skills.length ? { skills, errors } : { error: errors.join("; ") || "nothing importable found" };
}
