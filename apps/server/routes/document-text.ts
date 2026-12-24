// The rest of a document for read_file: the text of a file attached to this conversation or kept in the bot's own folders.
// Runs inside index.ts's /api/internal/ block, after the capability bearer is checked; the bot is the capability's, never
// a body field, and a file is read only from the bot's own folders, by the same rules as a published page.
import type { ServerResponse } from "node:http";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { z } from "zod";

import { numberedPages } from "../document-excerpts.ts";
import { DOCUMENT_EXTENSIONS, documentText, DocumentTextError } from "../document-text.ts";
import type { json as sendJson } from "../harness/http.ts";
import { openMessageFile, type OpenedMessageFile } from "../message-file.ts";
import { botFileSource, PageBundleError, type BotFolders } from "../pages/bundle.ts";
import { PDF_TEXT_LIMITS } from "../pdf-text-contract.ts";
import { linesOf } from "../tool-output.ts";
import { PASS } from "./table.ts";

export interface DocumentTextContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  readBody: () => Promise<unknown>;
  folders: BotFolders;
  /** Only an exact attachment referenced by this capability's conversation; the caller closes the handle. */
  openAttachment(path: string): Promise<OpenedMessageFile | null>;
}

const TEXT_FILE_BYTES = 1024 * 1024;
const requestSchema = z.object({
  path: z.string().min(1).max(4096),
  offset: z.number().int().optional(),
  limit: z.number().int().min(1).optional(),
  column: z.number().int().min(1).optional(),
});

class Unreadable extends Error {}

async function openInFolders(path: string, folders: BotFolders): Promise<OpenedMessageFile> {
  let source: string;
  try {
    source = await botFileSource(path, folders);
  } catch (error) {
    if (!(error instanceof PageBundleError)) throw error;
    throw new Unreadable(error.status === 403 ? "Only files in your working folder or attached to this conversation can be read. Save it there first." : `Nothing was found at ${path.slice(0, 200)}.`);
  }
  const info = await stat(source);
  if (!info.isFile()) throw new Unreadable("That is a folder, not a file.");
  if (info.size > PDF_TEXT_LIMITS.fileBytes) throw new Unreadable("The file is over 25 MB. Split it into smaller files.");
  const { roots, vmWorkspace } = await folders();
  return openMessageFile(source, vmWorkspace ? [vmWorkspace, ...roots] : roots);
}

async function textOf(file: OpenedMessageFile, signal: AbortSignal): Promise<string> {
  const extension = extname(file.name).toLowerCase();
  if (DOCUMENT_EXTENSIONS.has(extension)) return numberedPages(await documentText(await file.handle.readFile(), extension, signal));
  if (file.bytes > TEXT_FILE_BYTES) throw new Unreadable("The file is over 1 MB. Split it into smaller files.");
  const text = (await file.handle.readFile()).toString("utf8");
  if (text.includes("\u0000")) throw new Unreadable("That file has no text to read here.");
  return text;
}

export async function documentTextRoute(ctx: DocumentTextContext): Promise<typeof PASS | void> {
  if (ctx.method !== "POST" || ctx.path !== "/api/internal/document-text") return PASS;
  const request = requestSchema.safeParse(await ctx.readBody());
  if (!request.success) return void ctx.json(ctx.res, 400, { error: "Send the file's path; offset, limit and column are whole numbers, and limit and column start at 1." });
  const { path, offset, limit, column } = request.data;
  const abort = new AbortController();
  const disconnected = () => { if (!ctx.res.writableEnded) abort.abort(); };
  ctx.res.once("close", disconnected);
  try {
    const file = await ctx.openAttachment(path) ?? await openInFolders(path, ctx.folders);
    try {
      ctx.json(ctx.res, 200, { text: linesOf(await textOf(file, abort.signal), { offset: offset || undefined, limit, column }) });
    } finally {
      await file.handle.close();
    }
  } catch (error) {
    if (abort.signal.aborted) return;
    if (!(error instanceof Unreadable || error instanceof DocumentTextError)) throw error;
    ctx.json(ctx.res, 400, { error: error.message });
  } finally {
    ctx.res.removeListener("close", disconnected);
  }
}
