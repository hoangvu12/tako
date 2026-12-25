import { tmpdir } from "node:os";
import { parse } from "node:path";

import { under } from "../conversation-folders.ts";

/** What a Codex filesystem profile allows a command on `path`: the narrowest entry over it, nothing without one. */
export function codexAccess(filesystem: Record<string, string>, cwd: string, path: string): string {
  const places: Record<string, string> = { ":root": parse(path).root, ":workspace_roots": cwd, ":tmpdir": tmpdir(), ":slash_tmp": "/tmp" };
  const over = Object.entries(filesystem).map(([name, access]) => ({ at: places[name] ?? name, access }))
    .filter(({ at }) => !at.startsWith(":") && under(path, at)).sort((a, b) => b.at.length - a.at.length);
  return over[0]?.access ?? "none";
}
