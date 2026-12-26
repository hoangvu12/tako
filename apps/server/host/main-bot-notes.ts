import { rmSync } from "node:fs";
import { join } from "node:path";

import { foldForMatch } from "../memory-entries.ts";
import { recordMemoryChange } from "../memory-journal.ts";
import { removeMemoryFile } from "../message-db.ts";
import { readMemoryTopic, workspaceDir, writeMemoryTopic } from "../workspace.ts";
import { COMMITMENTS_TOPIC, parseCommitments, renderCommitments, type Commitment } from "./commitments.ts";
import { parsePrefs, PROACTIVE_TOPIC, renderPrefs, withRule, type ProactivePrefs } from "./proactive-prefs.ts";

function withoutDoubles(list: readonly Commitment[]): Commitment[] {
  const seen = new Set<string>();
  return list.filter(({ text }) => {
    const words = foldForMatch(text);
    return !seen.has(words) && Boolean(seen.add(words));
  });
}

function mergedCommitments(arriving: string, there: string): string {
  const [from, into] = [parseCommitments(arriving), parseCommitments(there)];
  return renderCommitments({ open: withoutDoubles([...from.open, ...into.open]), done: withoutDoubles([...from.done, ...into.done]) });
}

function mergedPrefs(arriving: string, there: string): string {
  const from = parsePrefs(arriving), into = parsePrefs(there);
  const rules = (["tell", "never"] as const).flatMap((rule) => from[rule].map((line) => ({ rule, line })));
  const merged = rules.reduce<ProactivePrefs>((prefs, { rule, line }) => withRule(prefs, rule, line) ?? prefs, into);
  return renderPrefs({ ...merged, quiet: from.quiet ?? into.quiet });
}

const NOTES = [{ topic: COMMITMENTS_TOPIC, merged: mergedCommitments }, { topic: PROACTIVE_TOPIC, merged: mergedPrefs }];

function change(botId: string, topic: string, before: string | null, after: string | null): void {
  recordMemoryChange(botId, { path: `memory/${topic}`, actor: "person", via: "proactive", before, after });
}

/** Copies the person's promises and wishes to the next main bot. The answer takes them away from the one before. */
export function copyMainBotNotes(fromId: string, toId: string): () => void {
  const notes = NOTES.flatMap(({ topic, merged }) => {
    const text = readMemoryTopic(fromId, topic);
    return text === null ? [] : [{ topic, text, merged }];
  });
  for (const { topic, text, merged } of notes) {
    const there = readMemoryTopic(toId, topic), after = there === null ? text : merged(text, there);
    writeMemoryTopic(toId, topic, after);
    change(toId, topic, there, after);
  }
  return () => {
    for (const { topic, text } of notes) {
      rmSync(join(workspaceDir(fromId), "memory", topic), { force: true });
      removeMemoryFile(fromId, `memory/${topic}`);
      change(fromId, topic, text, null);
    }
  };
}
