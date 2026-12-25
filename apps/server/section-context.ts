import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";

export const SECTION_CONTEXTS_FILE = join(DATA_DIR, "section-contexts.json");

interface SectionFile {
  version: 1;
  sections: string[];
}

const sectionFileSchema = z.object({
  version: z.literal(1),
  sections: z.array(z.string()).optional(),
});

const emptyFile = (): SectionFile => ({ version: 1, sections: [] });

function sectionName(section?: string | null): string {
  return section?.trim() || "";
}

function loadFile(forWrite = false): SectionFile {
  if (!existsSync(SECTION_CONTEXTS_FILE)) return emptyFile();
  try {
    const candidate = sectionFileSchema.safeParse(JSON.parse(readFileSync(SECTION_CONTEXTS_FILE, "utf8")));
    if (!candidate.success) throw new Error("Invalid sections file");
    const sections = [...new Set((candidate.data.sections ?? []).map(sectionName).filter(Boolean))];
    return { version: 1, sections };
  } catch {
    if (forWrite) throw new Error("Saved sections could not be read; the existing file was left unchanged");
    return emptyFile();
  }
}

function saveFile(data: SectionFile): void {
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  writeFileAtomic(SECTION_CONTEXTS_FILE, JSON.stringify(data, null, 2), { mode: 0o600 });
}

export function readSections(): string[] {
  return loadFile().sections;
}

export function readSectionsOrThrow(): string[] {
  return loadFile(true).sections;
}

export function ensureSections(names: (string | undefined)[]): boolean {
  const data = loadFile(true);
  const sections = [...new Set([...data.sections, ...names.map(sectionName).filter(Boolean)])];
  if (sections.length === data.sections.length) return false;
  saveFile({ ...data, sections });
  return true;
}

export function changeEmptySection(name: string, nextName: string | null): void {
  const data = loadFile(true);
  const index = data.sections.indexOf(name);
  if (index < 0) throw new Error("No such section");
  if (nextName !== null && nextName !== name && data.sections.includes(nextName)) {
    throw new Error("A section with that name already exists");
  }
  if (nextName === name) return;
  if (nextName === null) data.sections.splice(index, 1);
  else data.sections[index] = nextName;
  saveFile(data);
}

export interface SectionList {
  read(): string[];
  addedNew(names: (string | undefined)[]): boolean;
  change(name: string, nextName: string | null): void;
}

export const FILE_SECTIONS: SectionList = { read: readSections, addedNew: ensureSections, change: changeEmptySection };
