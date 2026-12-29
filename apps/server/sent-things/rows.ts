import type { DatabaseSync } from "node:sqlite";

import { afterLatestReset } from "../message-search-query.ts";

const mayHoldSomething = (row: "new" | "messages") =>
  `(${row}.kind = 'app' OR instr(${row}.json, '"forwarded":{') > 0 OR (${row}.kind = 'widget' AND instr(${row}.json, '"cards":{') > 0) OR (${row}.kind = 'text' AND (instr(${row}.json, '"document":{') > 0 OR instr(${row}.json, '"attachments":[') > 0 ` +
  `OR instr(${row}.text, '<attached-') > 0 OR instr(${row}.text, '](') > 0 OR instr(${row}.text, ']: ') > 0 OR instr(${row}.text, '://') > 0 OR instr(${row}.text, 'www.') > 0)))`;

const mayNameASite = (row: "new" | "messages") => `(${row}.kind = 'text' AND instr(${row}.json, '"role":"user"') > 0 AND ${row}.text GLOB '*[A-Za-z0-9].[A-Za-z]*')`;
const isWorthReading = (row: "new" | "messages") => `(${mayHoldSomething(row)} OR ${mayNameASite(row)})`;

const unread = (row: "new" | "messages") => `${row}.thread_id, ${row}.id, ${row}.at, 0, NULL`;

export function ensureSentThings(db: DatabaseSync): void {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sent_things'").get()) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`
      CREATE TABLE sent_things (
        thread_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        at INTEGER NOT NULL,
        read_by INTEGER NOT NULL,
        things TEXT,
        PRIMARY KEY (thread_id, message_id)
      ) WITHOUT ROWID;
      CREATE INDEX sent_things_unread ON sent_things (thread_id, read_by);
      CREATE TRIGGER sent_things_ai AFTER INSERT ON messages WHEN ${isWorthReading("new")} BEGIN
        INSERT OR REPLACE INTO sent_things SELECT ${unread("new")};
      END;
      CREATE TRIGGER sent_things_ad AFTER DELETE ON messages BEGIN
        DELETE FROM sent_things WHERE thread_id = old.thread_id AND message_id = old.id;
      END;
      CREATE TRIGGER sent_things_au AFTER UPDATE ON messages BEGIN
        DELETE FROM sent_things WHERE thread_id = old.thread_id AND message_id = old.id;
        INSERT INTO sent_things SELECT ${unread("new")} WHERE ${isWorthReading("new")};
      END;
      INSERT INTO sent_things SELECT ${unread("messages")} FROM messages WHERE ${isWorthReading("messages")};
    `);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export interface SentRow { threadId: string; messageId: string; at: number; things: string }

const ofTheseThreads = "thread_id IN (SELECT value FROM json_each(?))";

export function nextUnread(db: DatabaseSync, threadIds: string, reader: number): { threadId: string; messageId: string; json: string } | undefined {
  return db.prepare(
    "SELECT s.thread_id AS threadId, s.message_id AS messageId, m.json AS json FROM sent_things s JOIN messages m ON m.thread_id = s.thread_id AND m.id = s.message_id " +
    `WHERE s.${ofTheseThreads} AND s.read_by < ? LIMIT 1`,
  ).get(threadIds, reader) as { threadId: string; messageId: string; json: string } | undefined;
}

export function keepRead(db: DatabaseSync, { threadId, messageId }: Pick<SentRow, "threadId" | "messageId">, reader: number, things: string | null): void {
  db.prepare("UPDATE sent_things SET read_by = ?, things = ? WHERE thread_id = ? AND message_id = ?").run(reader, things, threadId, messageId);
}

export function readRows(db: DatabaseSync, threadIds: string): SentRow[] {
  return db.prepare(
    "SELECT s.thread_id AS threadId, s.message_id AS messageId, s.at AS at, s.things AS things FROM sent_things s " +
    `WHERE s.${ofTheseThreads} AND s.things IS NOT NULL AND ${afterLatestReset("s")} ORDER BY s.at DESC`,
  ).all(threadIds) as unknown as SentRow[];
}
