import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Design, DesignSummary } from "../../../packages/shared/design/design.ts";
import { writeFileAtomic } from "../atomic.ts";

const DESIGN_FILE = /^(dsg_[0-9a-f]{8})\.json$/;
const PICTURE_FILE = /^[\w-]+\.png$/;

export const newDesignId = (): string => `dsg_${randomBytes(4).toString("hex")}`;

const missing = (error: unknown): null => {
  if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
  throw error;
};

export class DesignStore {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
  }

  #file(botId: string, designId: string): string {
    return join(this.#dir, botId, `${designId}.json`);
  }

  #picture(botId: string, file: string): string {
    return join(this.#dir, botId, "pictures", file);
  }

  list(botId: string): DesignSummary[] {
    let files: string[];
    try { files = readdirSync(join(this.#dir, botId)); } catch (error) { return missing(error) ?? []; }
    return files.flatMap((file) => {
      const design = this.design(botId, DESIGN_FILE.exec(file)?.[1] ?? "");
      return design ? [{ id: design.id, name: design.name, revision: design.revision, updatedAt: design.updatedAt, screens: design.screens.length }] : [];
    }).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  design(botId: string, designId: string): Design | null {
    const bytes = this.bytes(botId, designId);
    return bytes && JSON.parse(bytes.toString("utf8")) as Design;
  }

  bytes(botId: string, designId: string): Buffer | null {
    if (!DESIGN_FILE.test(`${designId}.json`)) return null;
    try { return readFileSync(this.#file(botId, designId)); } catch (error) { return missing(error); }
  }

  save(botId: string, designId: string, design: Uint8Array): void {
    mkdirSync(join(this.#dir, botId, "pictures"), { recursive: true, mode: 0o700 });
    writeFileAtomic(this.#file(botId, designId), design, { mode: 0o600 });
  }

  async picture(botId: string, file: string): Promise<Buffer | null> {
    return PICTURE_FILE.test(file) ? readFile(this.#picture(botId, file)).catch(missing) : null;
  }

  savePicture(botId: string, file: string, bytes: Uint8Array): void {
    writeFileAtomic(this.#picture(botId, file), bytes, { mode: 0o600 });
  }

  dropPicture(botId: string, file: string): void {
    rmSync(this.#picture(botId, file), { force: true });
  }

  removeBot(botId: string): void {
    rmSync(join(this.#dir, botId), { recursive: true, force: true });
  }
}
