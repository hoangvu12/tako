import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Design } from "../../../packages/shared/design/design.ts";
import { plainDesignWithParts } from "../../../packages/shared/design/plain.ts";
import { filesOf } from "../../../packages/shared/design-drawing/files.ts";
import type { FontSheet } from "../../../packages/shared/design-drawing/font-choice.ts";
import { writeFileAtomic } from "../atomic.ts";
import { isKeptFont, sheetFile, sheetFileOfFont } from "./web-fonts.ts";

const IMAGE = String.raw`img_[\da-f]{16}_\d+x\d+\.(?:png|jpg|gif|webp)`;
const KEPT_IMAGE = new RegExp(`^${IMAGE}$`), KEPT_IMAGES = new RegExp(IMAGE, "g");

export const isKeptImage = (name: string): boolean => KEPT_IMAGE.test(name);

export const svgItWasDrawnFrom = (png: string): string => png.replace(/\.png$/, ".svg");

const modified = (file: string): number | undefined => statSync(file, { throwIfNoEntry: false })?.mtimeMs;

export const isKept = (folder: string, name: string): boolean => modified(join(folder, name)) !== undefined;

export function keptSheet(folder: string, family: string): FontSheet | undefined {
  const file = sheetFile(family);
  return isKept(folder, file) ? JSON.parse(readFileSync(join(folder, file), "utf8")) as FontSheet : undefined;
}

export function keptFilesOf(design: Design): Set<string> {
  const fonts = Object.values(plainDesignWithParts(design).nodes).flatMap(filesOf).filter(isKeptFont);
  const images = JSON.stringify(design).match(KEPT_IMAGES) ?? [];
  return new Set([...images, ...images.map(svgItWasDrawnFrom), ...fonts, ...fonts.map(sheetFileOfFont)]);
}

export const filesFolder = (dir: string, botId: string): string => join(dir, botId, "files");

export class KeptFiles {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
  }

  folder(botId: string): string {
    return filesFolder(this.#dir, botId);
  }

  botsWithFiles(): string[] {
    return modified(this.#dir) === undefined ? [] : readdirSync(this.#dir).filter((botId) => isKept(this.#dir, join(botId, "files")));
  }

  async read(botId: string, name: string): Promise<Buffer | null> {
    if (!isKeptImage(name) && !isKeptFont(name)) return null;
    return isKept(this.folder(botId), name) ? readFile(join(this.folder(botId), name)) : null;
  }

  save(botId: string, name: string, bytes: Uint8Array): void {
    if (this.touch(botId, [name])) return;
    mkdirSync(this.folder(botId), { recursive: true, mode: 0o700 });
    writeFileAtomic(join(this.folder(botId), name), bytes, { mode: 0o600 });
  }

  async copyFilesOf(design: Design, toBotId: string): Promise<void> {
    for (const name of keptFilesOf(design)) {
      if (!this.touch(toBotId, [name]) && isKept(this.folder(design.botId), name)) this.save(toBotId, name, await readFile(join(this.folder(design.botId), name)));
    }
  }

  touch(botId: string, names: Iterable<string>): boolean {
    const files = [...names].map((name) => join(this.folder(botId), name)), now = new Date();
    if (files.some((file) => modified(file) === undefined)) return false;
    for (const file of files) utimesSync(file, now, now);
    return true;
  }

  removeUnused(botId: string, { inUse, untouchedSince }: { inUse: ReadonlySet<string>; untouchedSince: number }): { leftForLater: boolean } {
    const unused = readdirSync(this.folder(botId)).filter((name) => !inUse.has(name)).map((name) => join(this.folder(botId), name));
    const old = unused.filter((file) => modified(file)! < untouchedSince);
    for (const file of old) rmSync(file);
    return { leftForLater: old.length < unused.length };
  }
}
