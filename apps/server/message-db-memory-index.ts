import type { DatabaseSync } from "node:sqlite";

export function ensureMemoryIndex(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_files (
      bot_id TEXT NOT NULL,
      path TEXT NOT NULL,
      text TEXT NOT NULL,
      mtime_ms INTEGER NOT NULL,
      bytes INTEGER NOT NULL,
      PRIMARY KEY (bot_id, path)
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
      text, content='memory_files', content_rowid='rowid', tokenize='unicode61'
    );
    CREATE TRIGGER IF NOT EXISTS memory_fts_ai AFTER INSERT ON memory_files BEGIN
      INSERT INTO memory_fts(rowid, text) VALUES (new.rowid, new.text);
    END;
    CREATE TRIGGER IF NOT EXISTS memory_fts_ad AFTER DELETE ON memory_files BEGIN
      INSERT INTO memory_fts(memory_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
    END;
    CREATE TRIGGER IF NOT EXISTS memory_fts_au AFTER UPDATE ON memory_files BEGIN
      INSERT INTO memory_fts(memory_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
      INSERT INTO memory_fts(rowid, text) VALUES (new.rowid, new.text);
    END;
  `);
}

export function ensureStandingRules(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS standing_rules (
      owner TEXT NOT NULL,
      ident TEXT NOT NULL,
      message_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (owner, ident)
    );
  `);
}

export function ensureLibraryStore(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS library_files (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      type TEXT NOT NULL,
      kind TEXT,
      name TEXT,
      norm TEXT,
      path TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (scope, path)
    );
    CREATE TABLE IF NOT EXISTS library_facts (
      id TEXT PRIMARY KEY,
      file_id TEXT NOT NULL,
      text TEXT NOT NULL,
      ident TEXT NOT NULL,
      learned_at INTEGER NOT NULL,
      writer TEXT,
      writer_name TEXT,
      source TEXT,
      message_id TEXT,
      state TEXT NOT NULL,
      import_key TEXT UNIQUE
    );
    CREATE INDEX IF NOT EXISTS library_facts_file ON library_facts(file_id, state);
    CREATE TABLE IF NOT EXISTS library_approved (
      fact_id TEXT PRIMARY KEY,
      at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS library_scopes (
      scope TEXT PRIMARY KEY,
      generation TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 0,
      imported_at INTEGER,
      report TEXT
    );
    CREATE TABLE IF NOT EXISTS library_ledger (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      scope TEXT NOT NULL,
      at INTEGER NOT NULL,
      op TEXT NOT NULL,
      fact TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS library_ledger_scope ON library_ledger(scope, seq);
    DROP TABLE IF EXISTS library_digests;
  `);
}
