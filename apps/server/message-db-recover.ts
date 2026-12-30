import { chmodSync, closeSync, existsSync, openSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { closeHolesInChats } from "./message-db-mend.ts";

/** Past this a full check would hold up every start for seconds; a large damaged file still fails on open or first use. */
const CHECK_MAX_BYTES = 512 * 1024 * 1024;
const CHUNK = 500;
const SKIP_LIMIT = 2 ** 50;
const CHUNK_BY_CHUNK_ROWS = 1_000_000;
const MAX_UNREADABLE_IN_A_ROW = 50_000;
const JSON_COLUMNS = ["json", "origin", "things"];
const SIDE_FILES = ["-wal", "-shm"];

export interface MessageDbRecovery { movedTo: string; rows: number; hasChats: boolean }

/** Transcripts are private: the file is created owner-only, and an existing file's permissive umask is repaired. */
export function ownerOnly(file: string): void {
  closeSync(openSync(file, "a", 0o600));
  try { chmodSync(file, 0o600); } catch {}
}

/** `build` on a freshly opened database, which is closed again when `build` throws: Windows cannot rename a file
 * this process still holds open, so a damaged file failing its schema must let go before it is moved aside. */
export function closedOnThrow(db: DatabaseSync, build: (db: DatabaseSync) => DatabaseSync): DatabaseSync {
  try { return build(db); } catch (error) {
    try { db.close(); } catch {}
    throw error;
  }
}

/** Windows antivirus and indexers hold a just-closed file for a moment: a rename that finds it busy is tried again. */
function renameRetrying(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try { renameSync(from, to); return; } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 20 || (code !== "EBUSY" && code !== "EPERM" && code !== "EACCES")) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

const damaged = (error: unknown): boolean => {
  const code = (error as { errcode?: unknown })?.errcode;
  return code === 11 || code === 26 || /malformed|not a database|corrupt|file is encrypted/i.test(error instanceof Error ? error.message : String(error));
};

function checked(db: DatabaseSync, file: string): void {
  if (!existsSync(file) || statSync(file).size > CHECK_MAX_BYTES) return;
  const row = db.prepare("PRAGMA quick_check(1)").get() as Record<string, unknown> | undefined;
  const verdict = row ? Object.values(row)[0] : "ok";
  if (verdict !== "ok") throw Object.assign(new Error(`database disk image is malformed: ${String(verdict)}`), { errcode: 11 });
  if (db.prepare("SELECT 1 FROM messages WHERE NOT json_valid(json) LIMIT 1").get()) throw Object.assign(new Error("database disk image is malformed: a message cannot be read"), { errcode: 11 });
}

/** Moves a database file and its -wal and -shm (those first, so a crash between never leaves a log beside the wrong file). */
function move(from: string, to: string): void {
  for (const suffix of SIDE_FILES) if (existsSync(from + suffix)) renameRetrying(from + suffix, to + suffix);
  renameRetrying(from, to);
}

function drop(file: string): void {
  for (const suffix of ["", ...SIDE_FILES]) rmSync(file + suffix, { force: true });
}

interface Table { name: string; sql: string | null }

function readableTables(db: DatabaseSync): Table[] {
  const tables: Table[] = [];
  try {
    for (const table of db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table'").iterate()) tables.push(table as unknown as Table);
  } catch (error) {
    console.warn(`[messages] the list of tables is damaged after ${tables.length} of them (${why(error)})`);
  }
  return tables;
}

function keptTables(old: DatabaseSync, into: DatabaseSync): Array<{ name: string; sql: string }> {
  const all = readableTables(old);
  const virtual = [...all, ...readableTables(into)].filter((table) => /^\s*CREATE\s+VIRTUAL\s+TABLE/i.test(table.sql ?? "")).map((table) => table.name);
  return all.filter((table): table is { name: string; sql: string } => Boolean(table.sql) && !table.name.startsWith("sqlite_")
    && !virtual.includes(table.name) && !virtual.some((name) => table.name.startsWith(`${name}_`)));
}

const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;

type Row = Record<string, never>;

const why = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const isReadable = (row: Row): boolean => JSON_COLUMNS.every((name) => {
  if (row[name] === undefined || row[name] === null) return true;
  try { JSON.parse(String(row[name])); return true; } catch { return false; }
});

function columnsOf(db: DatabaseSync, table: string): Array<{ name: string; pk: number }> {
  try { return db.prepare(`PRAGMA table_info(${quoted(table)})`).all() as Array<{ name: string; pk: number }>; } catch { return []; }
}

function carryTable(old: DatabaseSync, into: DatabaseSync, table: { name: string; sql: string }, carried: () => void): void {
  if (!columnsOf(into, table.name).length) into.exec(table.sql);
  const target = new Set(columnsOf(into, table.name).map((column) => column.name));
  const shared = columnsOf(old, table.name).filter((column) => target.has(column.name));
  if (!shared.length) return;
  const hasRowid = (old.prepare(`PRAGMA table_list(${quoted(table.name)})`).get() as { wr: number }).wr === 0;
  const names = [...(hasRowid ? ["_rowid"] : []), ...shared.map((column) => column.name)];
  const insert = into.prepare(`INSERT OR IGNORE INTO ${quoted(table.name)} (${names.map((name) => (name === "_rowid" ? "rowid" : quoted(name))).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`);
  const put = (row: Row) => {
    if (!isReadable(row)) return;
    try { if (insert.run(...names.map((name) => row[name]!)).changes) carried(); } catch {}
  };
  const list = shared.map((column) => quoted(column.name)).join(", ");
  if (hasRowid) carryByRowid(old, table.name, list, put);
  else carryByKey(old, table.name, list, shared.filter((column) => column.pk > 0).sort((a, b) => a.pk - b.pk).map((column) => quoted(column.name)), put);
}

function carryByKey(old: DatabaseSync, table: string, list: string, key: string[], put: (row: Row) => void): void {
  for (const direction of ["ASC", "DESC"]) {
    try {
      for (const row of old.prepare(`SELECT ${list} FROM ${quoted(table)} ORDER BY ${key.map((name) => `${name} ${direction}`).join(", ")}`).iterate()) put(row as Row);
      return;
    } catch (error) {
      console.warn(`[messages] ${table}: a row is damaged reading ${direction} (${why(error)})`);
    }
  }
}

function carryByRowid(old: DatabaseSync, table: string, list: string, put: (row: Row) => void): void {
  const after = old.prepare(`SELECT rowid AS _rowid, ${list} FROM ${quoted(table)} WHERE rowid > ? ORDER BY rowid LIMIT ${CHUNK}`);
  const one = old.prepare(`SELECT rowid AS _rowid, ${list} FROM ${quoted(table)} WHERE rowid = ?`);
  // the end is never read from max(rowid): a damaged last page, the usual crash, would hide the whole table
  let at = 0;
  for (;;) {
    let chunk: Row[];
    try { chunk = after.all(at) as Row[]; } catch {
      let skip = CHUNK, resumed = false;
      while (skip < SKIP_LIMIT) {
        try { after.all(at + skip); resumed = true; break; } catch { skip += skip < CHUNK_BY_CHUNK_ROWS ? CHUNK : skip; }
      }
      let unreadable = 0;
      while (resumed && skip - unreadable > 1) {
        const middle = Math.floor((unreadable + skip) / 2);
        try { after.all(at + middle); skip = middle; } catch { unreadable = middle; }
      }
      console.warn(`[messages] ${table}: rows after ${at} are damaged, ${resumed ? `reading on after ${at + skip}` : "nothing after them can be read"}`);
      let unreadableInARow = 0;
      for (let id = at + 1; id <= at + skip && unreadableInARow < MAX_UNREADABLE_IN_A_ROW; id++) {
        unreadableInARow++;
        try {
          const row = one.get(id) as Row | undefined;
          if (row) { put(row); unreadableInARow = 0; }
        } catch {}
      }
      if (!resumed) break;
      at += skip;
      continue;
    }
    for (const row of chunk) put(row);
    const furthest = chunk.reduce((most, row) => Math.max(most, Number(row._rowid)), at);
    if (furthest === at) break;
    at = furthest;
  }
}

function salvage(from: string, into: DatabaseSync): number {
  let old: DatabaseSync;
  try { old = new DatabaseSync(from, { readOnly: true, defensive: false }); } catch { return 0; }
  let rows = 0;
  try {
    // SQLite reads a file whose end is missing only with writable_schema on, which defensive mode ignores: https://sqlite.org/recovery.html, https://sqlite.org/c3ref/c_dbconfig_defensive.html
    old.exec("PRAGMA writable_schema = ON");
    const tables = keptTables(old, into);
    into.exec("BEGIN");
    try {
      for (const table of tables) {
        try { carryTable(old, into, table, () => { rows++; }); } catch (error) {
          console.warn(`[messages] ${table.name} could not be read any further (${why(error)})`);
        }
      }
      try { closeHolesInChats(old, into); } catch (error) {
        console.warn(`[messages] the chats could not be joined where a message is lost (${why(error)})`);
      }
      into.exec("COMMIT");
    } catch (error) {
      try { into.exec("ROLLBACK"); } catch {}
      throw error;
    }
  } finally { try { old.close(); } catch {} }
  return rows;
}

function latestKept(file: string): string | null {
  const prefix = `${basename(file)}.damaged-`;
  const kept = readdirSync(dirname(file)).filter((name) => name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length)))
    .sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)));
  return kept[0] ? join(dirname(file), kept[0]) : null;
}

function rebuild(file: string, from: string, open: (file: string) => DatabaseSync, reason: string): { db: DatabaseSync; recovered: MessageDbRecovery } {
  const recovering = `${file}.recovering`;
  console.warn(`[messages] recovering ${basename(file)} from ${basename(from)} (${reason})`);
  const fresh = open(recovering);
  let rows = 0;
  try { rows = salvage(from, fresh); } catch (error) {
    console.warn(`[messages] could not carry rows out of ${basename(from)} (${why(error)}); starting with an empty one`);
  }
  fresh.close();
  if (existsSync(file)) drop(file);
  move(recovering, file);
  console.warn(`[messages] kept the damaged file as ${from} and carried ${rows} readable rows into a new ${basename(file)}`);
  const db = open(file);
  return { db, recovered: { movedTo: from, rows, hasChats: db.prepare("SELECT 1 FROM messages LIMIT 1").get() !== undefined } };
}

export function openMessageDb(file: string, open: (file: string) => DatabaseSync, { check = true }: { check?: boolean } = {}): { db: DatabaseSync; recovered: MessageDbRecovery | null } {
  const recovering = `${file}.recovering`;
  if (existsSync(recovering)) {
    drop(recovering);
    const kept = existsSync(file) ? null : latestKept(file);
    if (kept) return rebuild(file, kept, open, "a recovery was cut off");
  }
  let db: DatabaseSync | undefined;
  try {
    db = open(file);
    if (check) checked(db, file);
    return { db, recovered: null };
  } catch (error) {
    if (!damaged(error)) throw error;
    try { db?.close(); } catch {}
    const movedTo = `${file}.damaged-${Date.now()}`;
    open(recovering).close();
    move(file, movedTo);
    return rebuild(file, movedTo, open, why(error));
  }
}

let checkedThisStart = false;
let recoveredThisStart: MessageDbRecovery | null = null;
let damagedThisStart = false;

export function openAtStart(file: string, open: (file: string) => DatabaseSync): DatabaseSync {
  const opened = openMessageDb(file, open, { check: !checkedThisStart });
  checkedThisStart = true;
  recoveredThisStart ??= opened.recovered;
  damagedThisStart ||= opened.recovered !== null;
  return opened.db;
}

export const wasDamagedAtStart = (): boolean => damagedThisStart;

export function takeStartRecovery(): MessageDbRecovery | null {
  const recovered = recoveredThisStart;
  recoveredThisStart = null;
  return recovered;
}
