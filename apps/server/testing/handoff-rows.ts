import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { HandoffView } from "../coordinator.ts";
import { view } from "../runtime-coordinator.ts";
import { openRuntimeStore } from "../runtime/store.ts";
import type { Assignment } from "../runtime/types.ts";

type SavedHandoff = Pick<Assignment, "id" | "rootId" | "requester" | "assignee" | "brief" | "status" | "executions" | "createdAt"> & Partial<Assignment>;

export function saveHandoffs(dataDir: string, rows: readonly SavedHandoff[]): void {
  const store = openRuntimeStore(join(dataDir, "runtime.db"));
  try {
    for (const row of rows) {
      store.insert({
        depth: row.parentId ? 1 : 0, origin: { kind: "outside", source: "chat", ref: row.requester.threadId ?? row.assignee.destination.threadId },
        mode: "work", reply: "resume", level: "ask", levelSource: "own", restarts: 0, lastActivityAt: row.startedAt ?? row.createdAt, result: "", version: 1, ...row,
      }, { kind: "enqueued", at: row.createdAt });
      if (row.status !== "queued") store.update(store.get(row.id)!, { kind: "started", at: row.createdAt });
    }
  } finally {
    store.close();
  }
}

export function readHandoffs(dataDir: string): HandoffView[] {
  const file = join(dataDir, "runtime.db");
  if (!existsSync(file)) return [];
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare("SELECT json FROM assignments ORDER BY created_at, rowid").all() as Array<{ json: string }>;
    return rows.map((row) => view(JSON.parse(row.json) as Assignment));
  } finally {
    db.close();
  }
}
