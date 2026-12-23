import { createReadStream } from "node:fs";
import { extname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Design } from "../../../../packages/shared/design/design.ts";
import { DESIGN_EXPORT_FORMATS, DESIGN_EXPORT_SCALES, type DesignExportRequest } from "../../../../packages/shared/design/export.ts";
import { messageFileDisposition } from "../../message-file.ts";
import { PASS, type RouteHandler } from "../../routes/table.ts";
import type { createDownloads } from "./downloads.ts";
import type { ExportOrder } from "./exporter.ts";
import { zipLength, zipOf } from "./zip-stream.ts";

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".pdf": "application/pdf", ".zip": "application/zip" };

export function orderIn({ format, scale = 1, node }: { format?: unknown; scale?: unknown; node?: unknown }): ExportOrder | { problem: string } {
  const [known, times] = [DESIGN_EXPORT_FORMATS.find((one) => one === format), DESIGN_EXPORT_SCALES.find((one) => one === scale)];
  if (!known) return { problem: `format is one of ${DESIGN_EXPORT_FORMATS.join(", ")}.` };
  if (!times) return { problem: `scale is one of ${DESIGN_EXPORT_SCALES.join(", ")}.` };
  return { format: known, scale: times, ...(typeof node === "string" && node ? { node } : {}) };
}

export interface ExportRouteDeps {
  designOf(botId: string, designId: string): Design | null;
  downloads: ReturnType<typeof createDownloads>;
}

export function createExportRoute({ designOf, downloads }: ExportRouteDeps): RouteHandler {
  return async ({ req, res, path, method, json, readBody }) => {
    const [, botId, designId, id, file] = /^\/api\/bots\/([\w-]+)\/designs\/(\w+)\/exports(?:\/([\w-]+)(\/file)?)?$/.exec(path) ?? [];
    if (!botId || !designId) return PASS;
    if (!id) {
      if (method !== "POST") return PASS;
      const design = designOf(botId, designId);
      if (!design) return json(res, 404, { error: "This Design was deleted." });
      const { screen, ...asked } = await readBody(req) as Partial<DesignExportRequest>;
      const order = orderIn({ ...asked, node: screen });
      return "problem" in order ? json(res, 400, { error: order.problem }) : json(res, 201, downloads.start(design, order));
    }
    const download = downloads.of(designId, id);
    if (!download) return json(res, 404, { error: "This export is gone. Start it again." });
    if (method === "DELETE" && !file) {
      downloads.cancel(id);
      return json(res, 200, { ok: true });
    }
    if (method !== "GET") return PASS;
    const { shown, files } = download;
    if (!file) return json(res, 200, shown);
    if (shown.state !== "ready") return json(res, 409, { error: "This export isn't ready yet." });
    const [only] = files, isOne = files.length === 1;
    res.writeHead(200, {
      "content-type": TYPES[extname(shown.file)]!, "content-length": String(isOne ? only!.size : zipLength(files)),
      "content-disposition": messageFileDisposition(shown.file), "cache-control": "private, no-store", "x-content-type-options": "nosniff",
    });
    download.beingSent += 1;
    await pipeline(isOne ? createReadStream(only!.path) : Readable.from(zipOf(files)), res).catch(() => res.destroy());
    download.beingSent -= 1;
  };
}
