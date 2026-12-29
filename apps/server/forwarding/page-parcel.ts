import { readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";

import { z } from "zod";

import { APP_LIMITS, type AppPayload } from "../../../packages/shared/app.ts";
import { BOT_HTML_NETWORK } from "../../../packages/shared/app-frame/csp.ts";
import type { AppDocs } from "../app-docs.ts";
import { ATTACHMENTS_DIR, saveFile, type SavedFile } from "../attachments.ts";

const pageParcel = z.object({
  title: z.string().max(APP_LIMITS.title),
  html: z.string(),
  bytes: z.number(),
  height: z.number().optional(),
  phoneHeight: z.number().optional(),
  format: z.literal("jsx").optional(),
  folder: z.string().optional(),
  files: z.record(z.string(), z.string()),
});
type PageParcel = z.output<typeof pageParcel>;

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

export async function packPage(page: PageParcel): Promise<SavedFile> {
  return saveFile(Readable.from([Buffer.from(JSON.stringify(page))]), "page.json", "application/json");
}

export function packedChatPage(docs: AppDocs, app: AppPayload): Promise<SavedFile> {
  const stored = docs.read(app.doc);
  if (!stored) throw fail(404, "This page is no longer kept.");
  const files = Object.keys(stored.data?.files ?? {}).flatMap((path) => {
    const data = docs.readFile(app.doc, path);
    return data ? [[path, data.toString("base64")]] : [];
  });
  return packPage({
    title: app.title, html: stored.html, bytes: app.bytes, files: Object.fromEntries(files),
    ...(app.height !== undefined ? { height: app.height } : {}),
    ...(app.phoneHeight !== undefined ? { phoneHeight: app.phoneHeight } : {}),
    ...(app.format ? { format: app.format } : {}),
    ...(stored.data?.folder ? { folder: stored.data.folder } : {}),
  });
}

export async function unpackPage(docs: AppDocs, path: string): Promise<AppPayload> {
  if (dirname(path) !== ATTACHMENTS_DIR) throw fail(400, "That page is not among the uploaded files.");
  const page = pageParcel.parse(JSON.parse(await readFile(path, "utf8")));
  const data = { ...(page.format ? { format: page.format } : {}), ...(page.folder ? { folder: page.folder } : {}) };
  const stored = docs.put({
    source: "html", html: page.html, ...(Object.keys(data).length ? { data } : {}),
    files: Object.entries(page.files).map(([name, content]) => ({ path: name, data: Buffer.from(content, "base64") })),
  });
  if (!stored.ok) throw fail(413, "There is no room left to keep this page.");
  return {
    v: 1, source: "html", title: page.title, doc: stored.doc, rev: 0, bytes: page.bytes,
    ...(page.height !== undefined ? { height: page.height } : {}),
    ...(page.phoneHeight !== undefined ? { phoneHeight: page.phoneHeight } : {}),
    ...(page.format ? { format: page.format } : {}),
    network: { connect: [...BOT_HTML_NETWORK.connect], resources: [...BOT_HTML_NETWORK.resources] },
  };
}
