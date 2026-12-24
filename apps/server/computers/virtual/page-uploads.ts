import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { rm } from "node:fs/promises";
import { basename, dirname, posix } from "node:path";
import type { Readable } from "node:stream";

import { BrowserUploadRefusal, namedUploadPaths } from "../../browser-upload.ts";
import type { UploadInDevice } from "../../browser/open-browser/device-uploads.ts";
import { inSecretFolder, SECRET_FILE_REFUSAL } from "../../secret-folder.ts";
import { trailError } from "../../trail.ts";

export type RunOnComputer = (command: string[], options: { input?: Readable; signal: AbortSignal }) => Promise<{ stdout: string }>;

const HOME = "/home/cua";
const COPIES = `${HOME}/.cache/tako-uploads`;
const IS_FILE_REACHED_WITHOUT_LINKS = 'if [ -f "$1" ] && [ "$(readlink -e -- "$1")" = "$1" ]; then echo saved; fi';
const KEEP_COPY = 'set -e; umask 077; mkdir -p "$1"; find "$1" -mindepth 1 -maxdepth 1 -mmin +1440 -exec rm -rf {} + || true; mkdir "$1/$2"; cat > "$1/$2/$3"';

async function savedOnComputer(path: string, run: RunOnComputer, signal: AbortSignal): Promise<string> {
  const file = posix.normalize(path.replace(/^~(?=\/)/, HOME));
  if (inSecretFolder(file)) throw new BrowserUploadRefusal(SECRET_FILE_REFUSAL);
  const saved = file.startsWith(`${HOME}/`) && (await run(["sh", "-c", IS_FILE_REACHED_WITHOUT_LINKS, "tako-upload", file], { signal })).stdout.trim() === "saved";
  if (!saved) throw new BrowserUploadRefusal(`No file was found at ${path}, neither in this conversation nor in ${HOME} on your computer. Save it under ${HOME}/workspace and pass its exact path, or ask the person to attach it.`);
  return file;
}

async function copyToComputer(file: string, run: RunOnComputer, signal: AbortSignal): Promise<string> {
  const id = randomUUID(), name = basename(file), input = createReadStream(file);
  try { await run(["sh", "-c", KEEP_COPY, "tako-upload", COPIES, id, name], { input, signal }); } finally { input.destroy(); }
  return posix.join(COPIES, id, name);
}

export async function uploadsOnComputer(uploads: UploadInDevice[], folder: string, run: RunOnComputer, signal: AbortSignal): Promise<string[]> {
  const copies = await namedUploadPaths(uploads.filter((one) => "file" in one), folder, Date.now(), { everyFile: true });
  try {
    const fromHere = copies.values();
    const there: string[] = [];
    for (const one of uploads) {
      there.push("savedThere" in one ? await savedOnComputer(one.savedThere, run, signal) : await copyToComputer(fromHere.next().value!, run, signal));
    }
    return there;
  } catch (error) {
    if (signal.aborted || error instanceof BrowserUploadRefusal) throw error;
    trailError("browser.upload", error, {});
    throw new BrowserUploadRefusal("The files could not be brought to your computer, so nothing was uploaded. Try again once.");
  } finally {
    for (const copy of copies) await rm(dirname(copy), { recursive: true, force: true });
  }
}
