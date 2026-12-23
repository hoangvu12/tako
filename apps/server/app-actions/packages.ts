import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { extract } from "tar";

import type { CatalogFile } from "./catalog.ts";

const DOWNLOAD_LIMIT_MS = 60_000;
const DOWNLOADS_AT_ONCE = 8;

export interface PackageToInstall { package: string; version: string; files: CatalogFile[] }

async function fetchFile(file: CatalogFile, into: string): Promise<void> {
  const response = await fetch(file.url, { signal: AbortSignal.timeout(DOWNLOAD_LIMIT_MS) });
  if (!response.ok) throw new Error(`The app's package couldn't be downloaded (${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (`sha512-${createHash("sha512").update(bytes).digest("base64")}` !== file.integrity) throw new Error("The app's package isn't the one this version of Tako was made with.");
  const cwd = join(into, file.path);
  await mkdir(cwd, { recursive: true });
  await pipeline(Readable.from([bytes]), extract({ cwd, strip: 1, filter: (_path, entry) => "type" in entry && (entry.type === "File" || entry.type === "Directory" || entry.type === "OldFile") }));
}

/** Packages on disk, each fetched once with the version and hash the list pins. */
export function createPackageStore(root: string) {
  const running = new Map<string, Promise<string>>();

  async function install(app: PackageToInstall): Promise<string> {
    const name = app.package.replace(/^@/u, "").replaceAll("/", "__");
    const folder = join(root, `${name}@${app.version}`);
    if (existsSync(folder)) return folder;
    const staging = join(root, `.new-${randomUUID()}`);
    try {
      const queue = [...app.files];
      await Promise.all(Array.from({ length: Math.min(DOWNLOADS_AT_ONCE, queue.length) }, async () => {
        for (let file = queue.shift(); file; file = queue.shift()) await fetchFile(file, staging);
      }));
      // another server of the same data folder may have been first
      await rename(staging, folder).catch((error) => { if (!existsSync(folder)) throw error; });
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
    const older = (await readdir(root)).filter((entry) => entry.startsWith(`${name}@`) && entry !== `${name}@${app.version}`);
    await Promise.all(older.map((entry) => rm(join(root, entry), { recursive: true, force: true }).catch(() => {})));
    return folder;
  }

  return {
    folder(app: PackageToInstall): Promise<string> {
      const key = `${app.package}@${app.version}`;
      const pending = running.get(key) ?? install(app).finally(() => running.delete(key));
      running.set(key, pending);
      return pending;
    },
  };
}
