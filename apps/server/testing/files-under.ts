import { readdirSync } from "node:fs";
import { join } from "node:path";

import { unlessGone } from "./unless-gone.ts";

export function filesUnder(dir: string): string[] {
  return (unlessGone(() => readdirSync(dir, { withFileTypes: true })) ?? []).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(path) : entry.isFile() ? [path] : [];
  });
}
