import type { LookupAddress } from "node:dns";
import { readFileSync } from "node:fs";

import type { Answer } from "../link-preview/net.ts";

const pages = JSON.parse(readFileSync(process.env.TAKO_TEST_RECORDED_PAGES!, "utf8")) as Record<string, { type?: string; body: string }>;

export const recordedResolve = async (): Promise<LookupAddress[]> => [{ address: "93.184.215.14", family: 4 }];

export async function recordedRequest(url: URL): Promise<Answer> {
  const page = pages[url.href];
  return page
    ? { status: 200, location: null, type: page.type ?? "text/html", body: Buffer.from(page.body) }
    : { status: 404, location: null, type: "", body: Buffer.alloc(0) };
}
