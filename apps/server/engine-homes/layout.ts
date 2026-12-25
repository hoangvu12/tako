import { createHash } from "node:crypto";
import { join, resolve } from "node:path";

import { type Audience, audienceMember } from "../audience.ts";

export function audienceHomeKey(audience: Audience): string {
  return audience === "team" ? "team" : `member-${createHash("sha256").update(audienceMember(audience)!).digest("hex").slice(0, 16)}`;
}

export function engineHomesRoot(dataDir: string): string {
  return join(resolve(dataDir), "engine-homes");
}
