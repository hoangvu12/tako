import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import type { Design } from "../../../../packages/shared/design/design.ts";
import type { DesignExport } from "../../../../packages/shared/design/export.ts";
import type { Exporter, ExportOrder } from "./exporter.ts";
import { fileName } from "./names.ts";
import type { ZipEntry } from "./zip-stream.ts";

const KEPT_AFTER_THE_END_MS = 15 * 60_000;

interface Download { designId: string; shown: DesignExport; files: ZipEntry[]; cancelled: boolean; beingSent: number }

async function allFilesIn(folder: string): Promise<ZipEntry[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
    const path = join(entry.parentPath, entry.name);
    return { name: relative(folder, path).replaceAll("\\", "/"), path, size: (await stat(path)).size };
  }));
}

const remove = (folder: string) => rm(folder, { recursive: true, force: true }).catch((error: Error) => console.warn(`designs: ${folder} wasn't removed: ${error.message}`));

export function createDownloads(exporter: Exporter, dir: string) {
  const downloads = new Map<string, Download>();
  const leftoversGone = remove(dir);

  async function make(download: Download, design: Design, order: ExportOrder): Promise<void> {
    const { id, of } = download.shown;
    const folder = join(dir, id);
    const forget = () => {
      downloads.delete(id);
      void remove(folder);
    };
    const forgetLater = () => void setTimeout(() => (download.beingSent ? forgetLater() : forget()), KEPT_AFTER_THE_END_MS).unref();
    try {
      await leftoversGone;
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const made = await exporter.export(design, order, { into: folder, wanted: () => !download.cancelled, finished: (done) => { download.shown = { ...download.shown, done }; } });
      if ("cancelled" in made || download.cancelled) return forget();
      if ("problem" in made) throw new Error(made.problem);
      download.files = await allFilesIn(folder);
      download.shown = { id, done: of, of, state: "ready", file: download.files.length === 1 ? download.files[0]!.name : `${fileName(design.name, "design")}.zip` };
    } catch (error) {
      download.shown = { ...download.shown, state: "failed", error: (error as Error).message };
    }
    forgetLater();
  }

  return {
    start(design: Design, order: ExportOrder): DesignExport {
      const id = randomUUID();
      const download: Download = { designId: design.id, shown: { id, done: 0, of: order.node ? 1 : design.screens.length, state: "working" }, files: [], cancelled: false, beingSent: 0 };
      downloads.set(id, download);
      void make(download, design, order);
      return download.shown;
    },
    of(designId: string, id: string): Download | undefined {
      const download = downloads.get(id);
      return download?.designId === designId ? download : undefined;
    },
    cancel(id: string): void {
      downloads.get(id)!.cancelled = true;
      downloads.delete(id);
    },
  };
}
