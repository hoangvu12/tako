// Security: a messenger file out is read only from directly inside the attachment store (a bot message's own attachment), never by a path that could reach the data folder or a workspace.
import { lstatSync, readFileSync } from "node:fs";
import { IMAGE_MAX_BYTES } from "../../../packages/shared/upload-limits.ts";
import { basename, dirname, resolve } from "node:path";

import { ATTACHMENTS_DIR, extensionForFileMime, extensionForMime, saveFile, saveImage } from "../attachments.ts";

const MAX_OUT_BYTES = 1024 * 1024 * 1024;

async function* once(bytes: Buffer): AsyncIterable<Uint8Array> {
  yield bytes;
}

export async function saveMessengerAttachment(bytes: Buffer, name: string, mime: string): Promise<{ path: string; kind: "image" | "file"; name: string } | null> {
  const type = mime.split(";")[0]!.trim().toLowerCase();
  try {
    if (extensionForMime(type) && bytes.byteLength <= IMAGE_MAX_BYTES) return { path: saveImage(bytes, type).path, kind: "image", name };
    if (!extensionForFileMime(type)) return null;
    const saved = await saveFile(once(bytes), name, type, { expectedBytes: bytes.byteLength });
    return { path: saved.path, kind: "file", name: saved.name };
  } catch {
    return null;
  }
}

export function readMessengerAttachment(path: string): { bytes: Buffer; mime: string; name: string } | null {
  const full = resolve(path);
  if (dirname(full) !== resolve(ATTACHMENTS_DIR)) return null;
  try {
    const info = lstatSync(full);
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_OUT_BYTES) return null;
    return { bytes: readFileSync(full), mime: "application/octet-stream", name: basename(full) };
  } catch {
    return null;
  }
}
