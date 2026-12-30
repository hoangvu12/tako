import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function skillsThatClaudeFinds(words: readonly string[], startedIn: string): string {
  const folders = [startedIn, ...words.filter((_, index) => words[index - 1] === "--add-dir")].map((folder) => join(folder, ".claude", "skills"));
  const files = folders.filter((folder) => existsSync(folder)).flatMap((folder) => readdirSync(folder).map((name) => join(folder, name, "SKILL.md")));
  return files.filter((file) => existsSync(file)).map((file) => {
    const [, name, description] = /^name: (.*)\ndescription: (.*)$/m.exec(readFileSync(file, "utf8")) ?? [];
    return `- ${name}: ${description}`;
  }).join("\n");
}
