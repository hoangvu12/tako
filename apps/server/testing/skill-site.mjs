// Loaded with --import by a test's real server: raw.githubusercontent.com answers with the files of DUSK_TEST_SKILL_SITE.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RAW = "https://raw.githubusercontent.com/", site = process.env.DUSK_TEST_SKILL_SITE, real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith(RAW)) return real(input, init);
  try { return new Response(readFileSync(join(site, url.slice(RAW.length)))); } catch { return new Response("", { status: 404 }); }
};
