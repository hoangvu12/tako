import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { listChanged } from "./list-changes.ts";
import { localDay } from "./local-time.ts";
import { factIdentity, foldForMatch } from "./memory-entries.ts";
import { memoryStoreDb } from "./message-db.ts";

export const WORLD_KINDS = ["person", "place", "organization"] as const;
export type WorldKind = typeof WORLD_KINDS[number];
export const WRITABLE_TYPES = ["world", "user_profile", "behavior", "workstream"] as const;
export type WritableType = typeof WRITABLE_TYPES[number];
export const LEGACY_TYPES = ["profile", "journal"] as const;
export type LibraryType = WritableType | typeof LEGACY_TYPES[number];
export type FactState = "live" | "history" | "quarantine";

export type Scope = `bot:${string}` | `user:${string}`;
export const botScope = (layer: string): Scope => `bot:${layer}`;
export const userScope = (owner: string): Scope => `user:${owner}`;
export const ABOUT_OWNER = "about";

export interface FactMeta {
  kind?: WorldKind;
  name?: string;
}

export interface LibraryFact {
  id: string;
  path: string;
  type: LibraryType;
  kind: WorldKind | null;
  name: string | null;
  text: string;
  learnedAt: number;
  writer: string | null;
  writerName: string | null;
  messageId: string | null;
  state: FactState;
  scope: Scope;
}

export interface Writer {
  id: string;
  name: string;
}

export const FACT_MAX_CHARS = 1_000;
export const RECALL_DEFAULT_LIMIT = 20;
export const RECALL_MAX_LIMIT = 50;

const db = () => memoryStoreDb();

export function inLibraryTransaction<T>(work: () => T): T {
  const handle = db();
  if (handle.isTransaction) return work();
  handle.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    handle.exec("COMMIT");
    return result;
  } catch (error) {
    handle.exec("ROLLBACK");
    throw error;
  }
}

export function slugOf(name: string): string {
  const slug = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return slug || "untitled";
}

export const normName = (name: string) => foldForMatch(name).normalize("NFKD").replace(/\p{M}/gu, "");

function folderOf(type: LibraryType, kind: string | null): string {
  if (type === "world") return `/bot/${kind}`;
  if (type === "workstream") return "/bot/workstream";
  if (type === "behavior") return "/bot/behavior";
  if (type === "user_profile") return "/user/profile";
  return `/bot/${type}`;
}

const NAMED_TYPES: ReadonlySet<LibraryType> = new Set(["world", "workstream"]);
export const isLegacyType = (type: string): type is typeof LEGACY_TYPES[number] => (LEGACY_TYPES as readonly string[]).includes(type);

interface FileRow { id: string; scope: Scope; type: LibraryType; kind: string | null; name: string | null; norm: string | null; path: string }

function fileByPath(scope: Scope, path: string): FileRow | null {
  return (db().prepare("SELECT id, scope, type, kind, name, norm, path FROM library_files WHERE scope = ? AND path = ?").get(scope, path) as FileRow | undefined) ?? null;
}

export function resolveFile(scope: Scope, type: LibraryType, meta: FactMeta, create: boolean, now = Date.now()): FileRow | null {
  const kind = type === "world" ? meta.kind ?? null : null;
  const folder = folderOf(type, kind);
  if (!NAMED_TYPES.has(type) && !(isLegacyType(type) && meta.name)) {
    const found = fileByPath(scope, folder);
    if (found || !create) return found;
    return insertFile(scope, type, kind, null, folder, now);
  }
  const name = meta.name!.replace(/\s+/g, " ").trim();
  const norm = normName(name);
  const same = db().prepare("SELECT id, scope, type, kind, name, norm, path FROM library_files WHERE scope = ? AND type = ? AND norm = ? AND coalesce(kind, '') = ?")
    .get(scope, type, norm, kind ?? "") as FileRow | undefined;
  if (same || !create) return same ?? null;
  const base = `${folder}/${slugOf(name)}`;
  let path = base;
  for (let n = 2; fileByPath(scope, path); n++) path = `${base}-${n}`;
  return insertFile(scope, type, kind, name, path, now);
}

function insertFile(scope: Scope, type: LibraryType, kind: string | null, name: string | null, path: string, now: number): FileRow {
  const row: FileRow = { id: randomUUID(), scope, type, kind, name, norm: name ? normName(name) : null, path };
  db().prepare("INSERT INTO library_files (id, scope, type, kind, name, norm, path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(row.id, scope, type, kind, name, row.norm, path, now);
  return row;
}

export function libraryGeneration(scope: Scope): "legacy" | "library" {
  const row = db().prepare("SELECT generation FROM library_scopes WHERE scope = ?").get(scope) as { generation: string } | undefined;
  return row?.generation === "library" ? "library" : "legacy";
}

export function libraryRevision(scope: Scope): number {
  const row = db().prepare("SELECT revision FROM library_scopes WHERE scope = ?").get(scope) as { revision: number } | undefined;
  return row?.revision ?? 0;
}

export function setGeneration(scope: Scope, generation: "legacy" | "library", report: unknown, now = Date.now()): void {
  db().prepare("INSERT INTO library_scopes (scope, generation, revision, imported_at, report) VALUES (?, ?, 1, ?, ?) " +
    "ON CONFLICT(scope) DO UPDATE SET generation = excluded.generation, revision = revision + 1, imported_at = excluded.imported_at, report = excluded.report")
    .run(scope, generation, now, report === undefined ? null : JSON.stringify(report));
  listChanged("memory");
}

type LibraryWatcher = (scope: Scope, heldBy?: string | null) => void;
let tellWatcher: LibraryWatcher | null = null;

export function onLibraryChange(watcher: LibraryWatcher): void {
  tellWatcher = watcher;
}

function bump(scope: Scope): void {
  db().prepare("INSERT INTO library_scopes (scope, generation, revision) VALUES (?, 'library', 1) ON CONFLICT(scope) DO UPDATE SET revision = revision + 1").run(scope);
  listChanged("memory");
  tellWatcher?.(scope);
}

export interface NewFact {
  type: LibraryType;
  meta: FactMeta;
  text: string;
  writer: Writer | null;
  source?: string;
  messageId?: string;
  state?: FactState;
  learnedAt?: number;
  importKey?: string;
}

export type WriteOutcome = { status: "saved" | "known"; path: string; id: string };

export function insertFact(scope: Scope, fact: NewFact, opts: { everyKeyedLine?: boolean } = {}): WriteOutcome {
  return inLibraryTransaction(() => {
    const now = fact.learnedAt ?? Date.now();
    const file = resolveFile(scope, fact.type, fact.meta, true, now)!;
    const text = fact.text.replace(/\s+/g, " ").trim();
    const ident = identOf(text);
    const state = fact.state ?? "live";
    if (fact.importKey && db().prepare("SELECT 1 FROM library_facts WHERE import_key = ?").get(fact.importKey)) return { status: "known", path: file.path, id: "" };
    const sameWordsCount = !(opts.everyKeyedLine && fact.importKey);
    const held = state === "live" && sameWordsCount ? heldTwin(file.id, ident) : null;
    const known = sameWordsCount ? db().prepare("SELECT id FROM library_facts WHERE file_id = ? AND ident = ? AND state = ?").get(file.id, ident, state) as { id: string } | undefined : undefined;
    if (known) {
      if (held) {
        approveInPlaceOf(held, known.id);
        bump(scope);
      }
      return { status: "known", path: file.path, id: known.id };
    }
    const id = randomUUID();
    db().prepare("INSERT INTO library_facts (id, file_id, text, ident, learned_at, writer, writer_name, source, message_id, state, import_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, file.id, text, ident, now, fact.writer?.id || null, fact.writer?.name || null, fact.source ?? null, fact.messageId ?? null, state, fact.importKey ?? null);
    if (held) approveInPlaceOf(held, id);
    bump(scope);
    if (state === "quarantine") tellWatcher?.(scope, fact.writer?.id || null);
    return { status: "saved", path: file.path, id };
  });
}

const identOf = (text: string) => factIdentity(foldForMatch(text.replace(/\s+/g, " ").trim()));

function heldTwin(fileId: string, ident: string): string | null {
  const row = db().prepare("SELECT id FROM library_facts WHERE file_id = ? AND ident = ? AND state = 'quarantine'").get(fileId, ident) as { id: string } | undefined;
  return row?.id ?? null;
}

function markApproved(id: string): void {
  db().prepare("INSERT INTO library_approved (fact_id, at) VALUES (?, ?) ON CONFLICT(fact_id) DO UPDATE SET at = excluded.at").run(id, Date.now());
}

function approveInPlaceOf(heldId: string, liveId: string): void {
  db().prepare("DELETE FROM library_facts WHERE id = ?").run(heldId);
  markApproved(liveId);
}

export function rejectHeld(scope: Scope, type: LibraryType, meta: FactMeta, text: string): string | null {
  return inLibraryTransaction(() => {
    const file = resolveFile(scope, type, meta, false);
    const held = file && heldTwin(file.id, identOf(text));
    if (!file || !held) return null;
    removeFacts([held]);
    bump(scope);
    return file.path;
  });
}

export type ForgetOutcome = { status: "forgotten"; path: string } | { status: "missing" } | { status: "foreign"; writerName: string };

export function forgetExact(scope: Scope, type: LibraryType, meta: FactMeta, text: string, onlyBy: string | null): ForgetOutcome {
  return inLibraryTransaction(() => {
    const file = resolveFile(scope, type, meta, false);
    if (!file) return { status: "missing" };
    const ident = identOf(text);
    const row = db().prepare("SELECT id, text, learned_at, writer, writer_name FROM library_facts WHERE file_id = ? AND ident = ? AND state = 'live' ORDER BY text = ? DESC").get(file.id, ident, text.replace(/\s+/g, " ").trim()) as
      { id: string; text: string; learned_at: number; writer: string | null; writer_name: string | null } | undefined;
    if (!row) return { status: "missing" };
    if (onlyBy !== null && row.writer !== onlyBy) return { status: "foreign", writerName: row.writer_name ?? "the person" };
    removeFacts([row.id]);
    bump(scope);
    return { status: "forgotten", path: file.path };
  });
}

export function removeFacts(ids: readonly string[]): void {
  if (!ids.length) return;
  const handle = db();
  const files = new Set<string>();
  for (const id of ids) {
    const row = handle.prepare("SELECT file_id FROM library_facts WHERE id = ?").get(id) as { file_id: string } | undefined;
    if (!row) continue;
    files.add(row.file_id);
    handle.prepare("DELETE FROM library_facts WHERE id = ?").run(id);
    handle.prepare("DELETE FROM library_approved WHERE fact_id = ?").run(id);
  }
  for (const file of files) {
    if (!handle.prepare("SELECT 1 FROM library_facts WHERE file_id = ?").get(file)) handle.prepare("DELETE FROM library_files WHERE id = ?").run(file);
  }
}

export interface ForgottenFact extends LibraryFact {
  source: string | null;
  importKey: string | null;
}

export function personForgets(scopes: readonly Scope[], ids: readonly string[]): ForgottenFact[] {
  const wanted = new Set(ids);
  const found = factsIn(scopes, ["live", "history", "quarantine"]).filter((fact) => wanted.has(fact.id));
  if (!found.length) return [];
  const origin = db().prepare("SELECT source, import_key FROM library_facts WHERE id = ?");
  const gone = found.map((fact): ForgottenFact => {
    const row = origin.get(fact.id) as { source: string | null; import_key: string | null };
    return { ...fact, source: row.source, importKey: row.import_key };
  });
  inLibraryTransaction(() => {
    removeFacts(gone.map((fact) => fact.id));
    for (const scope of new Set(gone.map((fact) => fact.scope))) bump(scope);
  });
  return gone;
}

export function personRevises(scopes: readonly Scope[], id: string, text: string): LibraryFact | null {
  const fact = factsIn(scopes).find((one) => one.id === id);
  if (!fact || !reviseFactText(id, text)) return null;
  return { ...fact, text: text.replace(/\s+/g, " ").trim() };
}

export function libraryFactRows(ids: readonly string[]): Array<Record<string, unknown>> {
  if (!ids.length) return [];
  return db().prepare(`SELECT f.*, l.scope, l.path FROM library_facts f JOIN library_files l ON l.id = f.file_id WHERE f.id IN (${ids.map(() => "?").join(", ")})`)
    .all(...ids) as Array<Record<string, unknown>>;
}

function reviseFactText(id: string, text: string): boolean {
  return inLibraryTransaction(() => {
    const row = db().prepare("SELECT f.text, f.learned_at, f.writer, f.state, l.id AS file_id, l.scope, l.type, l.kind, l.name, l.norm, l.path FROM library_facts f JOIN library_files l ON l.id = f.file_id WHERE f.id = ?")
      .get(id) as { text: string; learned_at: number; writer: string | null; state: FactState; file_id: string; scope: Scope; type: LibraryType; kind: string | null; name: string | null; norm: string | null; path: string } | undefined;
    if (!row) return false;
    const next = text.replace(/\s+/g, " ").trim();
    db().prepare("UPDATE library_facts SET text = ?, ident = ? WHERE id = ?").run(next, factIdentity(foldForMatch(next)), id);
    bump(row.scope);
    return true;
  });
}

export function restoreFact(fact: LibraryFact): WriteOutcome {
  return insertFact(fact.scope, {
    type: fact.type, meta: { ...(fact.kind ? { kind: fact.kind } : {}), ...(fact.name ? { name: fact.name } : {}) }, text: fact.text,
    writer: fact.writer || fact.writerName ? { id: fact.writer ?? "", name: fact.writerName ?? "" } : null, learnedAt: fact.learnedAt, state: fact.state,
    ...(fact.messageId ? { messageId: fact.messageId } : {}),
  });
}

export function putBack(fact: ForgottenFact): void {
  inLibraryTransaction(() => {
    const handle = db();
    if (handle.prepare("SELECT 1 FROM library_facts WHERE id = ?").get(fact.id)) return;
    const file = resolveFile(fact.scope, fact.type, { ...(fact.kind ? { kind: fact.kind } : {}), ...(fact.name ? { name: fact.name } : {}) }, true, fact.learnedAt)!;
    const keyFree = fact.importKey && !handle.prepare("SELECT 1 FROM library_facts WHERE import_key = ?").get(fact.importKey);
    handle.prepare("INSERT INTO library_facts (id, file_id, text, ident, learned_at, writer, writer_name, source, message_id, state, import_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(fact.id, file.id, fact.text, identOf(fact.text), fact.learnedAt, fact.writer, fact.writerName, fact.source, fact.messageId, fact.state, keyFree ? fact.importKey : null);
    bump(fact.scope);
  });
}

function deleteScope(scope: Scope): void {
  inLibraryTransaction(() => {
    const handle = db();
    handle.prepare("DELETE FROM library_approved WHERE fact_id IN (SELECT f.id FROM library_facts f JOIN library_files l ON l.id = f.file_id WHERE l.scope = ?)").run(scope);
    handle.prepare("DELETE FROM library_facts WHERE file_id IN (SELECT id FROM library_files WHERE scope = ?)").run(scope);
    handle.prepare("DELETE FROM library_files WHERE scope = ?").run(scope);
    handle.prepare("DELETE FROM library_ledger WHERE scope = ?").run(scope);
    handle.prepare("DELETE FROM library_scopes WHERE scope = ?").run(scope);
  });
}

export function forgetLibrary(scope: Scope): void {
  inLibraryTransaction(() => deleteScope(scope));
}

export function moveLibrary(from: Scope, to: Scope): number {
  return inLibraryTransaction(() => {
    const facts = factsIn([from], ["live", "history", "quarantine"]);
    for (const fact of facts) restoreFact({ ...fact, scope: to });
    forgetLibrary(from);
    return facts.length;
  });
}

export function factsIn(scopes: readonly Scope[], states: readonly FactState[] = ["live"]): LibraryFact[] {
  if (!scopes.length || !states.length) return [];
  const rows = db().prepare(
    `SELECT f.id, f.text, f.learned_at, f.writer, f.writer_name, f.message_id, f.state, l.path, l.type, l.kind, l.name, l.scope FROM library_facts f JOIN library_files l ON l.id = f.file_id ` +
    `WHERE l.scope IN (${scopes.map(() => "?").join(", ")}) AND f.state IN (${states.map(() => "?").join(", ")}) ORDER BY l.path, f.learned_at, f.id`,
  ).all(...scopes, ...states) as Array<{ id: string; text: string; learned_at: number; writer: string | null; writer_name: string | null; message_id: string | null; state: FactState; path: string; type: LibraryType; kind: WorldKind | null; name: string | null; scope: Scope }>;
  return rows.map((row) => ({ id: row.id, path: row.path, type: row.type, kind: row.kind, name: row.name, text: row.text, learnedAt: row.learned_at, writer: row.writer, writerName: row.writer_name, messageId: row.message_id, state: row.state, scope: row.scope }));
}

const STOP_WORDS = new Set(("a an and are as at be been but by did do does for from had has have he her his i if in into is it its me my no not of on or our she so than that the their them then there these they this to too was we were what when where which who whom why will with you your " +
  "about after all also any can could just more most much only other over same should some such very would").split(" "));

export function recallTokens(text: string): string[] {
  return [...new Set(normName(text).split(/[^\p{L}\p{N}]+/u).filter((word) => word && !STOP_WORDS.has(word)))];
}

export interface RecallAsk {
  query?: string;
  path?: string;
  within?: string;
  limit?: number;
}

export type RecallResult = { facts: LibraryFact[]; mode: "path" | "words" | "substring" | "none" } | { error: string };

function withinMatches(fact: LibraryFact, within: string): boolean {
  if ((WRITABLE_TYPES as readonly string[]).includes(within) || (LEGACY_TYPES as readonly string[]).includes(within)) return fact.type === within;
  const folder = within.replace(/\/+$/, "");
  return fact.path === folder || fact.path.startsWith(`${folder}/`);
}

export function recallFacts(scopes: readonly Scope[], ask: RecallAsk): RecallResult {
  const query = ask.query?.trim() ?? "";
  const path = ask.path?.trim() ?? "";
  if (Boolean(query) === Boolean(path)) return { error: "Give either query (a few words) or path (one file, like /bot/person/sally-kim), not both." };
  const live = factsIn(scopes);
  if (path) {
    const facts = live.filter((fact) => fact.path === path.replace(/\/+$/, ""));
    return { facts, mode: facts.length ? "path" : "none" };
  }
  const limit = ask.limit === undefined ? RECALL_DEFAULT_LIMIT : Math.trunc(ask.limit);
  if (!Number.isFinite(limit) || limit < 1 || limit > RECALL_MAX_LIMIT) return { error: `limit is a whole number from 1 to ${RECALL_MAX_LIMIT}.` };
  const candidates = ask.within ? live.filter((fact) => withinMatches(fact, ask.within!.trim())) : live;
  const newest = (a: LibraryFact, b: LibraryFact) => b.learnedAt - a.learnedAt || a.id.localeCompare(b.id);
  const terms = recallTokens(query);
  const scored = candidates.map((fact) => {
    const words = new Set(recallTokens(`${fact.name ?? ""} ${fact.path.replace(/[/-]/g, " ")} ${fact.text}`));
    return { fact, score: terms.filter((term) => words.has(term)).length };
  }).filter((one) => one.score > 0);
  if (scored.length) return { facts: scored.sort((a, b) => b.score - a.score || newest(a.fact, b.fact)).slice(0, limit).map((one) => one.fact), mode: "words" };
  const needle = normName(query);
  const literal = candidates.filter((fact) => normName(`${fact.name ?? ""} ${fact.path} ${fact.text}`).includes(needle)).sort(newest).slice(0, limit);
  return { facts: literal, mode: literal.length ? "substring" : "none" };
}

export function recentNotesWithin(scope: Scope, budget: number): { facts: LibraryFact[]; omitted: number } {
  const notes = factsIn([scope]).filter((fact) => fact.type !== "behavior" && fact.type !== "journal").sort((a, b) => b.learnedAt - a.learnedAt || a.id.localeCompare(b.id));
  const facts: LibraryFact[] = [];
  let used = 0;
  for (const fact of notes) {
    const size = fact.text.length + fact.path.length + 16;
    if (used + size > budget) break;
    facts.push(fact);
    used += size;
  }
  return { facts, omitted: notes.length - facts.length };
}

export function renderFile(facts: readonly LibraryFact[]): string {
  if (!facts.length) return "";
  const head = facts[0]!;
  const title = head.name ?? head.path;
  return `# ${title}\n\n${facts.map((fact) => `- ${localDay(fact.learnedAt)} · ${fact.text}${fact.writerName && head.type === "user_profile" ? ` (by ${fact.writerName})` : ""}`).join("\n")}\n`;
}

export function keepQuarantined(scopes: readonly Scope[], id: string): LibraryFact | null {
  const fact = factsIn(scopes, ["quarantine"]).find((one) => one.id === id);
  if (!fact) return null;
  inLibraryTransaction(() => {
    const known = db().prepare("SELECT live.id FROM library_facts live JOIN library_facts held ON held.file_id = live.file_id AND held.ident = live.ident WHERE held.id = ? AND live.state = 'live'").get(id) as { id: string } | undefined;
    if (known) approveInPlaceOf(id, known.id);
    else {
      db().prepare("UPDATE library_facts SET state = 'live' WHERE id = ?").run(id);
      markApproved(id);
    }
    bump(fact.scope);
  });
  return { ...fact, state: "live" };
}

export function heldFacts(scopes: readonly Scope[]): Array<{ fact: LibraryFact; source: string | null }> {
  const sourceOf = db().prepare("SELECT source FROM library_facts WHERE id = ?");
  return factsIn(scopes, ["quarantine"]).sort((a, b) => b.learnedAt - a.learnedAt || a.id.localeCompare(b.id))
    .map((fact) => ({ fact, source: (sourceOf.get(fact.id) as { source: string | null }).source }));
}

export function approvedSince(scopes: readonly Scope[], since: number): Array<{ fact: LibraryFact; approvedAt: number }> {
  const approvedAt = db().prepare("SELECT at FROM library_approved WHERE fact_id = ? AND at >= ?");
  return factsIn(scopes).flatMap((fact) => {
    const row = approvedAt.get(fact.id, since) as { at: number } | undefined;
    return row ? [{ fact, approvedAt: row.at }] : [];
  }).sort((a, b) => b.approvedAt - a.approvedAt || a.fact.id.localeCompare(b.fact.id));
}

export interface KnownFact {
  text: string;
  learnedAt: number;
  writer: string | null;
  writerName: string | null;
  source: string | null;
  messageId: string | null;
  state: FactState;
  approvedAt: number | null;
}

function profileRows(scope: Scope): Array<{ id: string; fact: KnownFact }> {
  const rows = db().prepare(
    "SELECT f.id, f.text, f.learned_at AS learnedAt, f.writer, f.writer_name AS writerName, f.source, f.message_id AS messageId, f.state, a.at AS approvedAt FROM library_facts f JOIN library_files l ON l.id = f.file_id " +
    "LEFT JOIN library_approved a ON a.fact_id = f.id WHERE l.scope = ? AND l.type = 'user_profile' " +
    "ORDER BY f.text, f.state = 'live' DESC, f.learned_at, f.state, f.writer, f.writer_name, f.source, f.message_id, a.at",
  ).all(scope) as unknown as Array<KnownFact & { id: string }>;
  return rows.map(({ id, ...fact }) => ({ id, fact }));
}

export const readProfile = (scope: Scope): KnownFact[] => profileRows(scope).map(({ fact }) => fact);

export function replaceProfile(scope: Scope, facts: readonly KnownFact[]): void {
  inLibraryTransaction(() => {
    const outdated = profileRows(scope);
    const take = (matches: (fact: KnownFact) => boolean) => {
      const at = outdated.findIndex(({ fact }) => matches(fact));
      return at < 0 ? undefined : outdated.splice(at, 1)[0];
    };
    const arriving = facts.filter((fact) => !take((here) => isDeepStrictEqual(here, fact)));
    if (!outdated.length && !arriving.length) return;
    const handle = db();
    for (const fact of arriving) {
      const changed = take((here) => here.text === fact.text);
      const id = changed?.id ?? randomUUID();
      if (!changed) {
        const file = resolveFile(scope, "user_profile", {}, true, fact.learnedAt)!;
        handle.prepare("INSERT INTO library_facts (id, file_id, text, ident, learned_at, state) VALUES (?, ?, ?, ?, ?, ?)").run(id, file.id, fact.text, identOf(fact.text), fact.learnedAt, fact.state);
      }
      handle.prepare("UPDATE library_facts SET learned_at = ?, writer = ?, writer_name = ?, source = ?, message_id = ?, state = ? WHERE id = ?")
        .run(fact.learnedAt, fact.writer, fact.writerName, fact.source, fact.messageId, fact.state, id);
      handle.prepare("DELETE FROM library_approved WHERE fact_id = ?").run(id);
      if (fact.approvedAt !== null) handle.prepare("INSERT INTO library_approved (fact_id, at) VALUES (?, ?)").run(id, fact.approvedAt);
    }
    removeFacts(outdated.map(({ id }) => id));
    bump(scope);
  });
}
