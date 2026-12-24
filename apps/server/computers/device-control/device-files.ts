import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { z } from "zod";

import { saveBotAttachment, type SavedBotAttachment } from "../../bot-attachment.ts";
import type { DeviceLink } from "../../device-link/link.ts";
import { DeviceLinkError } from "../../device-link/route.ts";
import { json, readBody } from "../../harness/http.ts";
import { openFileSavedSince } from "../../message-file.ts";
import type { BotTurn } from "./permissions.ts";

const ROUTE = "device-control-file";
const NAME = "x-tako-file-name";

const fileAsked = z.strictObject({
  bot: z.string().min(1).max(200),
  chat: z.string().min(1).max(200),
  turn: z.string().min(1).max(200),
  path: z.string().min(1).max(8_192),
  /** How long the turn has run: the two devices' clocks may differ. */
  turnMs: z.number().int().nonnegative(),
});
export type FileAsked = z.infer<typeof fileAsked>;

const statusOf = (error: unknown) => Number(Reflect.get(Object(error), "status")) || 500;

export function deviceFiles({ link, refused, dataDir }: {
  link: Pick<DeviceLink, "id" | "rawRequest" | "handleRawRequest">;
  refused(turn: BotTurn): boolean;
  dataDir: string;
}) {
  /** Security: decided here, on the device the file is on, by what attach_file allows at home outside a bot's own folders. */
  async function openHere({ path, turnMs, ...turn }: FileAsked) {
    if (refused(turn)) throw new DeviceLinkError(403, "The person doesn't let you use that computer now, so no file came from it.");
    const { name, bytes, handle } = await openFileSavedSince(path, { since: Date.now() - turnMs, refuse: [dataDir] });
    return { name, bytes, content: handle.createReadStream() };
  }

  async function openThere(deviceId: string, asked: FileAsked) {
    const answer = await link.rawRequest(deviceId, ROUTE, { headers: { "content-type": "application/json" }, body: Readable.from([JSON.stringify(asked)]) });
    if (answer.statusCode !== 200) throw new DeviceLinkError(answer.statusCode!, (await readBody(answer)).error);
    return { name: decodeURIComponent(String(answer.headers[NAME])), content: answer };
  }

  link.handleRawRequest(ROUTE, async (req, res) => {
    try {
      const { name, bytes, content } = await openHere(fileAsked.parse(await readBody(req)));
      res.writeHead(200, { "content-length": bytes, [NAME]: encodeURIComponent(name) });
      await pipeline(content, res);
    } catch (error) {
      if (!res.headersSent) json(res, statusOf(error), { error: error instanceof Error ? error.message : String(error) });
    }
  });

  return async function saveDeviceFile(deviceId: string, asked: FileAsked, name?: string): Promise<SavedBotAttachment> {
    const folder = await mkdtemp(join(tmpdir(), "tako-device-file-"));
    try {
      const file = deviceId === link.id ? await openHere(asked) : await openThere(deviceId, asked);
      const copy = join(folder, file.name.replace(/[\\/:]/g, "_"));
      await pipeline(file.content, createWriteStream(copy));
      return await saveBotAttachment({ path: pathToFileURL(copy).href, name, roots: [folder] });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  };
}
