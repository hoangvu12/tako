import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";

import { namedUploadPaths, sweepNamedCopies } from "../../browser-upload.ts";
import type { BotTurn } from "../../computers/device-control/permissions.ts";
import type { DeviceLink } from "../../device-link/link.ts";
import { DeviceLinkError } from "../../device-link/route.ts";
import { json, readBody } from "../../harness/http.ts";
import { openFileSavedSince } from "../../message-file.ts";
import { safeFileName } from "../cdp/downloads.ts";

const ROUTE = "device-browser-upload";
const ABOUT = "x-tako-upload";

const id = z.string().min(1).max(200);
const turn = z.strictObject({ bot: id, chat: id, turn: id });
/** `turnMs`: how long the turn has run, as the two devices' clocks may differ. */
const savedThere = z.strictObject({ path: z.string().min(1).max(8_192), turnMs: z.number().int().nonnegative() });
const upload = z.strictObject({ turn, file: z.union([z.strictObject({ name: z.string().min(1).max(1_000) }), savedThere]) });

/** A file from here, or the path of one the bot saved in this turn on the computer whose browser uploads it. */
export type UploadInDevice = { file: string; name: string | null } | { savedThere: string };

/** Where the files wait that a chat may upload in the person's browser. */
export const uploadsOf = (dataDir: string, chat: string) => join(dataDir, "browser-uploads", createHash("sha256").update(chat).digest("hex").slice(0, 16));

function newUploadsOf(dataDir: string, chat: string): string {
  const folder = uploadsOf(dataDir, chat);
  sweepNamedCopies(dirname(folder), Date.now());
  return folder;
}

/** Brings files to the computer whose browser uploads them, where only that chat can use them. */
export function deviceUploads({ link, refused, dataDir }: {
  link: Pick<DeviceLink, "id" | "rawRequest" | "handleRawRequest">;
  refused(turn: BotTurn): boolean;
  dataDir: string;
}) {
  async function keep(chat: string, name: string, content: Readable): Promise<string> {
    const folder = join(newUploadsOf(dataDir, chat), randomUUID());
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const path = join(folder, safeFileName(name));
    await pipeline(content, createWriteStream(path, { mode: 0o600 }));
    return path;
  }

  /** Security: decided here, on the computer the file is on, by what attach_file allows. */
  async function keepSaved(chat: string, { path, turnMs }: z.infer<typeof savedThere>): Promise<string> {
    const { name, handle } = await openFileSavedSince(path, { since: Date.now() - turnMs, refuse: [dataDir] });
    return keep(chat, name, handle.createReadStream());
  }

  function requireAllowed(asked: BotTurn): void {
    if (refused(asked)) throw new DeviceLinkError(403, "The person doesn't let you use that computer now, so no file was uploaded.");
  }

  link.handleRawRequest(ROUTE, async (req, res) => {
    try {
      const { turn: asked, file } = upload.parse(JSON.parse(decodeURIComponent(String(req.headers[ABOUT]))));
      requireAllowed(asked);
      json(res, 200, { path: "name" in file ? await keep(asked.chat, file.name, req) : await keepSaved(asked.chat, file) });
    } catch (error) {
      req.resume();
      json(res, error instanceof DeviceLinkError ? error.status : 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  async function ask(deviceId: string, about: z.input<typeof upload>, body?: Readable): Promise<string> {
    const answer = await link.rawRequest(deviceId, ROUTE, { headers: { "content-type": "application/octet-stream", [ABOUT]: encodeURIComponent(JSON.stringify(about)) }, body });
    const said = await readBody(answer);
    if (answer.statusCode !== 200) throw new DeviceLinkError(answer.statusCode!, said.error);
    return said.path;
  }

  function saved(deviceId: string, asked: BotTurn, file: z.infer<typeof savedThere>): Promise<string> {
    if (deviceId !== link.id) return ask(deviceId, { turn: asked, file });
    requireAllowed(asked);
    return keepSaved(asked.chat, file);
  }

  return async function uploadToDevice(deviceId: string, asked: BotTurn, uploads: UploadInDevice[], turnMs: number): Promise<string[]> {
    const copies = await namedUploadPaths(uploads.filter((one) => "file" in one), newUploadsOf(dataDir, asked.chat), Date.now(), { everyFile: true });
    const fromHere = copies.values();
    try {
      const there: string[] = [];
      for (const one of uploads) {
        if ("savedThere" in one) there.push(await saved(deviceId, asked, { path: one.savedThere, turnMs }));
        else {
          const copy = fromHere.next().value!;
          there.push(deviceId === link.id ? copy : await ask(deviceId, { turn: asked, file: { name: basename(copy) } }, createReadStream(copy)));
        }
      }
      return there;
    } finally {
      if (deviceId !== link.id) for (const copy of copies) await rm(dirname(copy), { recursive: true, force: true });
    }
  };
}
