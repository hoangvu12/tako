import { readFileSync } from "node:fs";
import { join } from "node:path";

const RAW = "https://raw.githubusercontent.com/", site = process.env.DUSK_TEST_SKILL_SITE, real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (new URL(url).hostname === "127.0.0.1") return real(input, init);
  if (!url.startsWith(RAW)) throw new TypeError("fetch failed");
  try { return new Response(readFileSync(join(site, url.slice(RAW.length)))); } catch { return new Response("", { status: 404 }); }
};
