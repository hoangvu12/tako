import { rmSync } from "node:fs";
import { join } from "node:path";

import type { ProactivePrefs } from "../../../packages/shared/check-in.ts";
import { recordMemoryChange } from "../memory-journal.ts";
import { removeMemoryFile } from "../message-db.ts";
import { readMemoryTopic, workspaceDir, writeMemoryTopic } from "../workspace.ts";
import { parsePrefs, PROACTIVE_TOPIC, renderPrefs, withRule } from "./proactive-prefs.ts";

function mergedPrefs(arriving: string, there: string): string {
  const from = parsePrefs(arriving), into = parsePrefs(there);
  const rules = (["tell", "never"] as const).flatMap((rule) => from[rule].map((line) => ({ rule, line })));
  const merged = rules.reduce<ProactivePrefs>((prefs, { rule, line }) => withRule(prefs, rule, line) ?? prefs, into);
  return renderPrefs({ ...merged, quiet: from.quiet ?? into.quiet });
}

const PATH = `memory/${PROACTIVE_TOPIC}`;

function change(botId: string, before: string | null, after: string | null): void {
  recordMemoryChange(botId, { path: PATH, actor: "person", via: "proactive", before, after });
}

export function copyMainBotNotes(fromId: string, toId: string): { removeFromOldBot(): void } {
  const text = readMemoryTopic(fromId, PROACTIVE_TOPIC);
  if (text !== null) {
    const there = readMemoryTopic(toId, PROACTIVE_TOPIC), after = there === null ? text : mergedPrefs(text, there);
    writeMemoryTopic(toId, PROACTIVE_TOPIC, after);
    change(toId, there, after);
  }
  return {
    removeFromOldBot() {
      if (text === null) return;
      rmSync(join(workspaceDir(fromId), PATH), { force: true });
      removeMemoryFile(fromId, PATH);
      change(fromId, text, null);
    },
  };
}
