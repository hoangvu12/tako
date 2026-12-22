import { z } from "zod";

import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import { isValidSshAlias } from "../vps-config.ts";

const botId = z.string().regex(/^[\w-]{8,128}$/u);
const answer = z.object({ status: z.number().int(), body: z.unknown() });

export const nameHere = (link: Pick<DeviceLink, "devices">): string => link.devices().find((device) => device.self)?.name ?? "this device";

export const moveBegin = linkRoute("bot-move-begin", z.object({ bot: botId, into: botId.optional(), sendsAllPlaces: z.literal(true).optional() }), z.object({}));

export const updateFirst = (device: string): string => `Update Takodachi on ${device} first. Its version would lose some of what this bot has.`;

export const PARCEL_UPLOAD = "parcel";

export const UNANSWERED_MS = Number(process.env.DUSK_TEST_MOVE_UNANSWERED_MS) || 3 * 60_000;

export const movePart = linkRoute("bot-move-part", z.object({ bot: botId, upload: z.string().regex(/^[\w-]{1,64}$/u), offset: z.number().int().min(0), data: z.string() }),
  z.object({ received: z.number().int() }));

const uploadName = z.string().regex(/^[\w-]{1,64}$/u);
export const moveFiles = linkRoute("bot-move-files", z.object({
  bot: botId,
  folder: uploadName,
  sent: z.object({ upload: uploadName, files: z.array(z.number().int().min(0)) }).optional(),
}), z.object({ missing: z.array(z.number().int()) }));

export const moveChats = linkRoute("bot-move-chats", z.object({
  bot: botId,
  chats: uploadName,
  sent: z.array(z.object({ threadId: z.string(), upload: uploadName })).optional(),
}), z.object({ differ: z.array(z.string()), attachments: z.array(z.string()) }));

export const moveRequest = linkRoute("bot-move-request", z.object({
  bot: botId,
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  route: z.string().startsWith("/").max(16_000),
  json: z.unknown().optional(),
  bytes: z.string().optional(),
  upload: z.string().regex(/^[\w-]{1,64}$/u).optional(),
  type: z.string().max(200).optional(),
}), answer);

export const carriedComputer = z.object({
  computer: z.enum(["cloud", "vm", "local", "browser", "off"]).optional(),
  vpsAlias: z.string().refine(isValidSshAlias).optional(),
  auto: z.object({ computerId: z.string().min(1).max(128), kind: z.enum(["ssh", "e2b"]) }).optional(),
});

export const moveDone = linkRoute("bot-move-done", z.object({ bot: botId, folder: uploadName, on: z.array(z.string().max(200)).max(500), computer: carriedComputer, stayedBehind: z.string() }), z.object({}));

export const moveJoin = linkRoute("bot-move-join", z.object({ bot: botId, into: botId, folder: uploadName, stayedBehind: z.string() }), z.object({}));

export const moveLive = linkRoute("bot-move-live", z.object({ bot: botId }), z.object({}));

export const moveAbandon = linkRoute("bot-move-abandon", z.object({ bot: botId }), z.object({}));
