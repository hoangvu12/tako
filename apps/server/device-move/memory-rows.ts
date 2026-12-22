import { z } from "zod";

import { botScope } from "../memory-library.ts";
import { memoryStoreDb, transaction } from "../message-db.ts";

type Value = string | number | null;
const OWNED_BY = { memory_facts: "owner", standing_rules: "owner", library_scopes: "scope", library_files: "scope", library_ledger: "scope", library_digests: "scope" } as const;
type Table = keyof typeof OWNED_BY | "library_facts";
const TABLES = [...Object.keys(OWNED_BY), "library_facts"] as Table[];
const NUMBERED_OR_WORKED_OUT_HERE: ReadonlySet<string> = new Set(["seq", "embedding", "embed_model"]);

const rowSchema = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));
export const memoryRowsSchema = z.record(z.string(), z.array(rowSchema));
export type MemoryRows = z.infer<typeof memoryRowsSchema>;

const OF_THIS_BOT = "file_id IN (SELECT id FROM library_files WHERE scope = ?)";
const whose = (table: Table) => (table === "library_facts" ? OF_THIS_BOT : `${OWNED_BY[table]} = ?`);
const ownerIn = (table: Table, botId: string) => (table !== "library_facts" && OWNED_BY[table] === "owner" ? botId : botScope(botId));
const columnsOf = (table: Table) => (memoryStoreDb().prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(({ name }) => name).filter((name) => !NUMBERED_OR_WORKED_OUT_HERE.has(name));

export function memoryRowsOf(botId: string): MemoryRows {
  return Object.fromEntries(TABLES.map((table) => [table, memoryStoreDb().prepare(`SELECT ${columnsOf(table).join(", ")} FROM ${table} WHERE ${whose(table)} ORDER BY rowid`).all(ownerIn(table, botId)) as Array<Record<string, Value>>]));
}

export function replaceMemoryRows(botId: string, rows: MemoryRows): void {
  transaction(() => {
    for (const table of [...TABLES].reverse()) memoryStoreDb().prepare(`DELETE FROM ${table} WHERE ${whose(table)}`).run(ownerIn(table, botId));
    for (const table of TABLES) {
      const columns = columnsOf(table);
      const insert = memoryStoreDb().prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`);
      for (const row of rows[table] ?? []) insert.run(...columns.map((column) => (table !== "library_facts" && column === OWNED_BY[table] ? ownerIn(table, botId) : row[column] ?? null)));
    }
  });
}
