import { z } from "zod";

import type { AppPayload } from "../../../packages/shared/app.ts";
import type { Forwarded } from "../../../packages/shared/forwarded.ts";
import { TAKO_COLOR_NAMES } from "../../../packages/shared/wire.ts";
import type { AppDocs } from "../app-docs.ts";
import { decodeAttachmentAttribute } from "../message-file.ts";
import { unpackPage } from "./page-parcel.ts";

const forwardedBody = z.object({
  from: z.object({ botId: z.string().regex(/^[\w-]+$/), name: z.string().min(1).max(200), color: z.enum(TAKO_COLOR_NAMES) }),
  by: z.enum(["bot", "person"]),
  text: z.string().min(1).optional(),
  hasPage: z.literal(true).optional(),
});

const LAST_FILE = /(?:^|\n+)<attached-file path="([^"\n]+)" name="[^"\n]*" \/>$/;

export type Arrived =
  | { ok: true; forwarded: Forwarded; text: string; page?: AppPayload }
  | { ok: false; error: string };

export async function arrivedForward(docs: AppDocs, sent: unknown, text: string): Promise<Arrived> {
  const parsed = forwardedBody.safeParse(sent);
  if (!parsed.success) return { ok: false, error: "forwarded must say from which bot, by whom, and hold the words" };
  const { hasPage, ...forwarded } = parsed.data;
  const packed = hasPage ? LAST_FILE.exec(text) : null;
  if (hasPage && !packed) return { ok: false, error: "the forwarded page is missing" };
  if (!packed) return forwarded.text || text ? { ok: true, forwarded, text } : { ok: false, error: "nothing to forward" };
  return { ok: true, forwarded, text: text.slice(0, packed.index), page: await unpackPage(docs, decodeAttachmentAttribute(packed[1]!)) };
}
