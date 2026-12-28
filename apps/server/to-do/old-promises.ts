import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";

import { TO_DO_CHARS, type ToDoWaitsFor } from "../../../packages/shared/to-do.ts";
import { recordMemoryChange } from "../memory-journal.ts";
import { removeMemoryFile } from "../message-db.ts";
import { readMemoryTopic, workspaceDir } from "../workspace.ts";
import type { KeptToDo, ToDoListStore } from "./to-do-list.ts";

const PROMISES_TOPIC = "commitments.md";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const startOf = (day: string): number => Date.parse(`${day}T00:00:00Z`);

function waitsForIn(who: string | undefined): ToDoWaitsFor {
  return who && /\bowes\b|\bowe (?:me|us)\b|\bowed by\b|\bpromised (?:me|us)\b|^(?:(?:i|we)(?:['’]m|['’]re| am| are) )?(?:still )?waiting (?:on|for)\b/i.test(who) ? "other" : "person";
}

export function promisesIn(text: string, now: number): KeptToDo[] {
  const items: KeptToDo[] = [];
  let isDone: boolean | null = null;
  for (const raw of text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").split(/\r?\n/)) {
    const heading = /^#{1,6}\s+(.+)$/.exec(raw.trim())?.[1];
    if (heading) isDone = /done|closed|finished/i.test(heading);
    const [head, ...parts] = /^\s*[-*]\s+(.+)$/.exec(raw)?.[1]?.split(" · ") ?? [];
    if (!head?.trim() || isDone === null) continue;
    const field = (name: string) => parts.flatMap((part) => new RegExp(`^${name}[:\\s]\\s*(.+)$`, "i").exec(part.trim())?.[1]?.trim() ?? [])[0];
    const day = (name: string) => { const value = field(name); return value && DATE.test(value) ? value : undefined; };
    const who = field("who"), due = day("due"), since = day("since"), done = day("done");
    const name = head.trim(), line = who ?? "", cut = [name.length > TO_DO_CHARS.name ? name : "", line.length > TO_DO_CHARS.line ? line : ""];
    const addedAt = since ? startOf(since) : now;
    items.push({
      id: randomBytes(4).toString("hex"), name: name.slice(0, TO_DO_CHARS.name), line: line.slice(0, TO_DO_CHARS.line), nextStep: "", notes: cut.filter(Boolean).join("\n"),
      waitsFor: isDone ? null : waitsForIn(who), state: isDone ? "done" : "to-do", canActNow: !isDone, heldUpBy: [], ...(due ? { due } : {}),
      addedAt, changedAt: isDone && done ? startOf(done) : addedAt,
    });
  }
  return items;
}

export function moveInOldPromises(botId: string, list: Pick<ToDoListStore, "takeIn">, now: number): void {
  const text = readMemoryTopic(botId, PROMISES_TOPIC);
  if (text === null) return;
  const path = `memory/${PROMISES_TOPIC}`;
  list.takeIn(promisesIn(text, now));
  rmSync(join(workspaceDir(botId), path), { force: true });
  removeMemoryFile(botId, path);
  recordMemoryChange(botId, { path, actor: "import", via: "move", before: text, after: null });
}
