import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { z } from "zod";

import { namedUploadPaths, sweepNamedCopies } from "../../browser-upload.ts";
import type { BotTurn } from "../../computers/device-control/permissions.ts";
import type { DeviceLink } from "../../device-link/link.ts";
import { DeviceLinkError } from "../../device-link/route.ts";
import { json, readBody } from "../../harness/http.ts";
import { safeFileName } from "../cdp/downloads.ts";

const ROUTE = "device-browser-upload";
const ABOUT = "x-tako-upload";

const id = z.string().min(1).max(200);
const upload = z.strictObject({ bot: id, chat: id, turn: id, name: z.string().min(1).max(1_000) });

/** Where the files wait that a chat may upload in the person's browser. */
export const uploadsOf = (dataDir: string, chat: string) => join(dataDir, "browser-uploads", createHash("sha256").update(chat).digest("hex").slice(0, 16));

function newUploadsOf(dataDir: string, chat: string): string {
  const folder = uploadsOf(dataDir, chat);
  sweepNamedCopies(dirname(folder), Date.now());
  return folder;
}

/** Brings files from here to the computer whose browser uploads them, where only that chat can use them. */
export function deviceUploads({ link, refused, dataDir }: {
  link: Pick<DeviceLink, "id" | "rawRequest" | "handleRawRequest">;
  refused(turn: BotTurn): boolean;
  dataDir: string;
}) {
  link.handleRawRequest(ROUTE, async (req, res) => {
    try {
      const { name, ...turn } = upload.parse(JSON.parse(decodeURIComponent(String(req.headers[ABOUT]))));
      if (refused(turn)) throw new DeviceLinkError(403, "The person doesn't let you use that computer now, so no file went there.");
      const folder = join(newUploadsOf(dataDir, turn.chat), randomUUID());
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const path = join(folder, safeFileName(name));
      await pipeline(req, createWriteStream(path, { mode: 0o600 }));
      json(res, 200, { path });
    } catch (error) {
      req.resume();
      json(res, error instanceof DeviceLinkError ? error.status : 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  async function sendTo(deviceId: string, turn: BotTurn, path: string): Promise<string> {
    const about = encodeURIComponent(JSON.stringify({ ...turn, name: basename(path) } satisfies z.input<typeof upload>));
    const answer = await link.rawRequest(deviceId, ROUTE, { headers: { "content-type": "application/octet-stream", [ABOUT]: about }, body: createReadStream(path) });
    const body = await readBody(answer);
    if (answer.statusCode !== 200) throw new DeviceLinkError(answer.statusCode!, body.error);
    return body.path;
  }

  return async function uploadToDevice(deviceId: string, turn: BotTurn, files: Array<{ file: string; name: string | null }>): Promise<string[]> {
    const copies = await namedUploadPaths(files, newUploadsOf(dataDir, turn.chat), Date.now(), { everyFile: true });
    if (deviceId === link.id) return copies;
    try {
      const there: string[] = [];
      for (const copy of copies) there.push(await sendTo(deviceId, turn, copy));
      return there;
    } finally {
      for (const copy of copies) await rm(dirname(copy), { recursive: true, force: true });
    }
  };
}
