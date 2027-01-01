import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

function unlessGone<Found>(reads: () => Found, whenGone: Found): Found {
  try {
    return reads();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return whenGone;
    throw error;
  }
}

function filesIn(folder: string): string[] {
  return unlessGone(() => readdirSync(folder, { withFileTypes: true }), []).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return filesIn(path);
    return entry.isFile() ? [path] : [];
  });
}

export function filesWith(words: string, folder: string): string[] {
  return filesIn(folder)
    .filter((file) => unlessGone(() => readFileSync(file).includes(words), false))
    .map((file) => `the file ${relative(folder, file)}`);
}
