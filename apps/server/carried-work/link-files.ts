import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, rmSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { json as readJson } from "node:stream/consumers";
import { z } from "zod";

import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { json } from "../harness/http.ts";

const ROUTE = "carried-file";
const UNFETCHED_MS = 10 * 60_000;
const wanted = z.object({ file: z.string().uuid() });

export function createLinkFiles(link: Pick<DeviceLink, "rawRequest" | "handleRawRequest">) {
  const offered = new Map<string, { to: string; path: string; fetched?(): void }>();

  link.handleRawRequest(ROUTE, async (req, res, caller) => {
    const asked = wanted.safeParse(await readJson(req).catch(() => null));
    const offer = asked.success ? offered.get(asked.data.file) : undefined;
    const size = offer?.to === caller.id ? statSync(offer.path, { throwIfNoEntry: false })?.size : undefined;
    if (size === undefined) return json(res, 404, { error: "That file is no longer offered." });
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": size });
    await pipeline(createReadStream(offer!.path), res).then(() => offer!.fetched?.(), () => res.destroy());
  });

  return {
    offerOnce(to: string, path: string): string {
      const file = randomUUID();
      const fetched = () => {
        clearTimeout(unfetched);
        offered.delete(file);
        rmSync(path, { force: true });
      };
      const unfetched = setTimeout(fetched, UNFETCHED_MS);
      unfetched.unref();
      offered.set(file, { to, path, fetched });
      return file;
    },

    async whileOffered<T>(to: string, path: string, use: (file: string) => Promise<T>): Promise<T> {
      const file = randomUUID();
      offered.set(file, { to, path });
      try { return await use(file); } finally { offered.delete(file); }
    },

    async bring(from: string, file: string, path: string): Promise<void> {
      const asked = Buffer.from(JSON.stringify({ file }));
      const answer = await link.rawRequest(from, ROUTE, { headers: { "content-type": "application/json", "content-length": asked.length }, body: Readable.from([asked]) });
      if (answer.statusCode !== 200) {
        answer.resume();
        throw new DeviceLinkError(503, "The file with the work could not be fetched.");
      }
      try { await pipeline(answer, createWriteStream(path, { mode: 0o600 })); } catch (error) {
        rmSync(path, { force: true });
        if (["ENOSPC", "EDQUOT"].includes((error as NodeJS.ErrnoException).code ?? "")) throw new DeviceLinkError(409, "There is not enough free space for the work.");
        throw new DeviceLinkError(504, "The connection broke while the work was on its way.");
      }
    },
  };
}

export type LinkFiles = ReturnType<typeof createLinkFiles>;
