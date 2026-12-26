import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { NATIVE_CLIENT_ENVS } from "../../packages/shared/native-connectors.ts";

export function nativeClientsFrom(text: string, env: NodeJS.ProcessEnv, names: readonly string[] = NATIVE_CLIENT_ENVS): Record<string, string> {
  const wanted = new Set(names.filter((name) => !env[name]?.trim()));
  const found: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!m || !wanted.has(m[1]!)) continue;
    const value = m[2]!.trim().replace(/^(["'])(.*)\1$/, "$2");
    if (value) found[m[1]!] = value;
  }
  return found;
}

export function loadDevNativeClients(env: NodeJS.ProcessEnv = process.env): number {
  let text: string;
  try {
    text = readFileSync(env.TAKO_ENV || join(homedir(), ".config/tako/tako.env"), "utf8");
  } catch {
    return 0;
  }
  const found = nativeClientsFrom(text, env);
  Object.assign(env, found);
  return Object.keys(found).length;
}
