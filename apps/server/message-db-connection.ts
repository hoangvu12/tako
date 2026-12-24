import { existsSync } from "node:fs";
import type { DatabaseSync, StatementSync } from "node:sqlite";

import { MessageSearchWorker } from "./message-search-worker.ts";

let handle: DatabaseSync | null = null;
let handlePath: string | null = null;
let handleCheckedAt = 0;
let statements = new Map<string, StatementSync>();
/** SQLite keeps writing to a database file deleted under it without an error, so the file is looked for again this often. */
const FILE_RECHECK_MS = 1_000;
let searchWorker: MessageSearchWorker | null = null;
let closingSearch: Promise<void> = Promise.resolve();

export function currentMessageDb(file: string, open: () => DatabaseSync): DatabaseSync {
  if (handle && handlePath === file && Date.now() - handleCheckedAt < FILE_RECHECK_MS) return handle;
  if (handle && handlePath === file && existsSync(file)) {
    handleCheckedAt = Date.now();
    return handle;
  }
  try {
    handle?.close();
  } catch {}
  statements = new Map();
  handle = open();
  handlePath = file;
  handleCheckedAt = Date.now();
  return handle;
}

export function preparedStatement(database: DatabaseSync, sql: string): StatementSync {
  let statement = statements.get(sql);
  if (!statement) statements.set(sql, statement = database.prepare(sql));
  return statement;
}

export function messageSearchWorker(file: string): MessageSearchWorker {
  return searchWorker ??= new MessageSearchWorker(file);
}

/** Await before maintenance replaces the database or shutdown releases its lease. */
export async function closeMessageSearch(): Promise<void> {
  const worker = searchWorker;
  searchWorker = null;
  if (worker) closingSearch = Promise.all([closingSearch, worker.close()]).then(() => {});
  await closingSearch;
}

export function closeMessageDb(): void {
  void closeMessageSearch();
  try {
    handle?.close();
  } catch {}
  handle = null;
  handlePath = null;
  statements = new Map();
}
