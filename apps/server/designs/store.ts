import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Design, DesignPictureFile, DesignSummary } from "../../../packages/shared/design/design.ts";
import { writeFileAtomic } from "../atomic.ts";
import { isDiskFull } from "../sqlite-rollback.ts";

const DESIGN_FILE = /^(dsg_[0-9a-f]{8})\.json$/;
const PICTURE_FILE = /^[\w-]+\.png$/;

interface SummaryFile { designFileMtimeMs: number; summary: DesignSummary }

export const newDesignId = (): string => `dsg_${randomBytes(4).toString("hex")}`;

export const summaryOf = ({ id, name, revision, updatedAt, screens }: Design): DesignSummary => ({ id, name, revision, updatedAt, screens: screens.length });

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

  #summaryFile(botId: string, designId: string): string {
    return join(this.#dir, botId, `${designId}.summary.json`);
  }

  #picture(botId: string, file: string): string {
    return join(this.#dir, botId, "pictures", file);
  }

  list(botId: string): DesignSummary[] {
    let files: string[];
    try { files = readdirSync(join(this.#dir, botId)); } catch (error) { return missing(error) ?? []; }
    return files.flatMap((file) => this.summary(botId, DESIGN_FILE.exec(file)?.[1] ?? "") ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  summary(botId: string, designId: string): DesignSummary | null {
    const designFileMtimeMs = this.#modified(botId, designId);
    if (designFileMtimeMs === null) return null;
    const kept = this.#keptSummary(botId, designId);
    if (kept?.designFileMtimeMs === designFileMtimeMs) return kept.summary;
    return this.#keepSummaryIfItFits(botId, { ...summaryOf(this.design(botId, designId)!), picture: kept?.summary.picture });
  }

  design(botId: string, designId: string): Design | null {
    const bytes = this.bytes(botId, designId);
    return bytes && JSON.parse(bytes.toString("utf8")) as Design;
  }

  bytes(botId: string, designId: string): Buffer | null {
    if (!DESIGN_FILE.test(`${designId}.json`)) return null;
    try { return readFileSync(this.#file(botId, designId)); } catch (error) { return missing(error); }
  }

  save(botId: string, design: Uint8Array, summary: Omit<DesignSummary, "picture">): DesignSummary {
    mkdirSync(join(this.#dir, botId, "pictures"), { recursive: true, mode: 0o700 });
    writeFileAtomic(this.#file(botId, summary.id), design, { mode: 0o600 });
    return this.#keepSummaryIfItFits(botId, { ...summary, picture: this.#keptSummary(botId, summary.id)?.summary.picture });
  }

  remove(botId: string, designId: string): boolean {
    const summary = this.summary(botId, designId);
    if (!summary) return false;
    rmSync(this.#file(botId, designId));
    rmSync(this.#summaryFile(botId, designId), { force: true });
    if (summary.picture) this.dropPicture(botId, summary.picture.file);
    return true;
  }

  setPicture(botId: string, designId: string, picture: DesignPictureFile | undefined): DesignSummary | null {
    const before = this.summary(botId, designId);
    if (!before) return null;
    const summary = this.#keepSummary(botId, { ...before, picture });
    if (before.picture && before.picture.file !== picture?.file) this.dropPicture(botId, before.picture.file);
    return summary;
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

  takeIn(botId: string, folder: string): void {
    cpSync(folder, join(this.#dir, botId), { recursive: true });
    for (const file of readdirSync(folder).filter((name) => DESIGN_FILE.test(name))) {
      const design: Design = { ...JSON.parse(readFileSync(join(folder, file), "utf8")) as Design, botId };
      writeFileAtomic(this.#file(botId, design.id), JSON.stringify(design), { mode: 0o600 });
    }
  }

  removeBot(botId: string): void {
    rmSync(join(this.#dir, botId), { recursive: true, force: true });
  }

  #modified(botId: string, designId: string): number | null {
    return DESIGN_FILE.test(`${designId}.json`) ? statSync(this.#file(botId, designId), { throwIfNoEntry: false })?.mtimeMs ?? null : null;
  }

  #keptSummary(botId: string, designId: string): SummaryFile | null {
    try { return JSON.parse(readFileSync(this.#summaryFile(botId, designId), "utf8")) as SummaryFile; } catch (error) { return missing(error); }
  }

  #keepSummaryIfItFits(botId: string, summary: DesignSummary): DesignSummary {
    try { return this.#keepSummary(botId, summary); } catch (error) {
      if (!isDiskFull(error)) throw error;
      return summary;
    }
  }

  #keepSummary(botId: string, summary: DesignSummary): DesignSummary {
    const file: SummaryFile = { designFileMtimeMs: this.#modified(botId, summary.id)!, summary };
    writeFileAtomic(this.#summaryFile(botId, summary.id), JSON.stringify(file), { mode: 0o600 });
    return summary;
  }
}
