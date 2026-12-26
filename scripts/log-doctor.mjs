#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { readTrail } from "../apps/desktop/trail.mjs";
import { defaultLogDirs, parseWhen } from "./trail.mjs";

const HELP = `usage: node scripts/log-doctor.mjs [--since 2d] [--dir <folder>]... [--grep <regex>]
  [--top 40] [--min 1] [--samples 1] [--all] [--json] [--state <file>] [--no-save]`;

/** a request slower than this is a signature of its own (streams and long polls excepted) */
export const SLOW_MS = 3000;
const LEVEL_WEIGHT = { error: 3, warn: 2, info: 1 };

/**
 * What is already known about a signature, so the list says it instead of someone digging again. Add a line when a
 * cause is found; take it out once the fix shipped and the signature is gone.
 */
export const KNOWN = Object.freeze([
  { re: /local ui: could not answer \S+ \(Invalid InterceptionId/, note: "a reload cancelled the request: quiet since 2026-11-14" },
  { re: /egress: the home's public address is unknown/, note: "asked over a bare fetch: fixed 2026-11-14, asks the tunnel's node" },
  { re: /computer update: .* could not update yet/, note: "image tag shipped before it was published: guarded since f4a6e70bf" },
  { re: /startup HTTP cache cleared \(no-persisted-version/, note: "another app copy shares this userData and rewrites last-run-version.json: not the app" },
]);

export function parseArgs(argv) {
  const out = { since: "2d", dirs: [], grep: null, top: 40, min: 1, samples: 1, all: false, json: false, state: null, save: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i], next = () => argv[++i];
    if (arg === "--since") out.since = next();
    else if (arg === "--dir") out.dirs.push(next());
    else if (arg === "--grep") out.grep = next();
    else if (arg === "--top") out.top = Number(next()) || 40;
    else if (arg === "--min") out.min = Number(next()) || 1;
    else if (arg === "--samples") out.samples = Math.max(0, Number(next()) || 0);
    else if (arg === "--all") out.all = true;
    else if (arg === "--json") out.json = true;
    else if (arg === "--state") out.state = next();
    else if (arg === "--no-save") out.save = false;
    else if (arg === "--help" || arg === "-h") out.help = true;
    else throw new Error(`unknown argument ${arg}\n${HELP}`);
  }
  return out;
}

/** lines whose subject is a name (a bot's): one signature for all of them */
const SUBJECTS = [[/^(computer update: ).+? (could not update yet|is on the new version)/, "$1<bot> $2"]];
/** a path segment after one of these is an id */
const COLLECTIONS = /\/(tunnels|channels|sessions|workspaces|clouds|bots|accounts|machines|threads|routines|homes)\/[^/\s?)"]+/g;

export function signature(text) {
  let out = String(text);
  for (const [re, to] of SUBJECTS) out = out.replace(re, to);
  return out
    .replace(COLLECTIONS, "/$1/<id>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<id>")
    .replace(/\[?\b(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{1,4}\]?(?=[\s,):]|$)/gi, (all) => (/[a-f]|::/i.test(all) ? "<ip>" : all))
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "<ip>")
    .replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{8,}\b/gi, "<h>")
    .replace(/\b(?=[a-z2-7]*[2-7])(?=[a-z2-7]*[a-z])[a-z2-7]{10,12}\b/g, "<id>")
    .replace(/\b\d+(?:\.\d+)?\s?(ms|s|m|h|d|KB|MB|GB|KiB|MiB|GiB|B)\b/g, "<n>$1")
    // an http status stays: a 502 and a 503 are different stories
    .replace(/\b\d+\b/g, (all, at, whole) => (all.length === 3 && /\b(?:http|answered|status) $/.test(whole.slice(Math.max(0, at - 9), at)) ? all : "<n>"))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

/** this computer had no network: worth a look when it repeats, never an error of ours */
const OFFLINE = /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_NAME_NOT_RESOLVED|getaddrinfo ENOTFOUND|\(enotfound\)|: ENOTFOUND\b|no network for/i;

export function levelOf(text, hint = null) {
  if (OFFLINE.test(text)) return "warn";
  if (/\b(?:error|errors|failed|fail|fails|crash(?:ed)?|exited|exception|fatal|refused|denied|unreadable|killed|cannot|can't|could not)\b|\bERR_|\b5\d\d\b/i.test(text)) return "error";
  if (/\b(?:retrying|retry|retried|waits?|waiting|lost|unknown|timeout|timed out|aborted|dropped|slow|unreachable|isn't answering|did not|didn't|not answer)\b|ENOTFOUND|ECONNRESET|ENETUNREACH|ECONNREFUSED/i.test(text)) return "warn";
  return hint === "error" ? "warn" : "info";
}

/** a continuation of a stack trace or a printed object: never a signature of its own */
const NOISE = /^(?:\s*at\s|\s*[\^{}\]]+\s*$|Node\.js v|\s*(?:code|errno|syscall|address|port|requireStack|path):\s|\s*$|\s*throw err;?$|node:internal\/)/;

/** "[iso] message" (server.log, desktop-crashes.log) */
export function parseBracketed(line) {
  const match = /^\[(\d{4}-\d\d-\d\dT[\d:.]+Z)\]\s?(.*)$/.exec(line);
  return match ? { at: Date.parse(match[1]), text: match[2] } : null;
}

/** a trail event that says something went wrong or slowly, as a line; null for the rest */
export function trailLine(event) {
  const where = String(event.path ?? "").split("?")[0].replace(/\/[0-9a-f-]{16,}(?=\/|$)/gi, "/:id");
  const what = `${event.method ? `${event.method} ` : ""}${where}`.trim();
  if (Number(event.status) >= 400) return { text: `trail ${event.ev}: ${what} answered ${event.status}`, hint: Number(event.status) >= 500 ? "error" : null };
  const streaming = /stream|events|wait|websockify/.test(String(event.kind ?? "")) || /\/events\b|\/wait\b|websockify/.test(where) || /stream\.(?:end|close)$/.test(event.ev);
  if (Number(event.ms) > SLOW_MS && !streaming) return { text: `trail ${event.ev}: slow ${what} (over ${SLOW_MS / 1000} s, via ${event.via ?? "?"})`, hint: null, warn: true };
  if (/\.(?:retry|lost|fail|failed|error|drop)$/.test(event.ev) || event.ok === false) return { text: `trail ${event.ev}: ${event.reason ?? event.msg ?? event.error ?? event.stop ?? what}`, hint: "error" };
  return null;
}

/** lines into groups: one per source and signature, with counts, first and last seen, and a few samples */
export function group(lines, { samples = 1 } = {}) {
  const groups = new Map();
  for (const line of lines) {
    if (!line || NOISE.test(line.text)) continue;
    const sig = signature(line.text);
    if (!sig) continue;
    const key = `${line.source}\u0000${sig}`;
    let entry = groups.get(key);
    if (!entry) {
      entry = { key, source: line.source, signature: sig, level: line.warn ? "warn" : levelOf(line.text, line.hint), count: 0, first: line.at, last: line.at, samples: [] };
      groups.set(key, entry);
    }
    entry.count += 1;
    if (line.at < entry.first) entry.first = line.at;
    if (line.at > entry.last) entry.last = line.at;
    if (entry.samples.length < samples) entry.samples.push(line.text.slice(0, 400));
  }
  return [...groups.values()];
}

/** errors before warnings, many before few; a new signature counts double */
export function rank(groups, seen = null) {
  for (const entry of groups) {
    entry.new = Boolean(seen) && !seen.has(entry.key);
    entry.known = KNOWN.find((item) => item.re.test(entry.signature) || entry.samples.some((sample) => item.re.test(sample)))?.note ?? null;
    entry.score = LEVEL_WEIGHT[entry.level] * entry.count * (entry.new ? 2 : 1);
  }
  return groups.sort((a, b) => b.score - a.score || b.last - a.last);
}

/** push(...many) overflows the call stack past ~100k items (two weeks of a busy log) */
export function append(into, items) {
  for (const item of items) into.push(item);
  return into;
}

/** this computer: the app's logs folder (or --dir), plain logs and the trail */
export async function readLocal(dirs, since) {
  const lines = [];
  for (const dir of dirs) {
    const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    for (const name of names.filter((one) => /^(?:server|desktop-crashes|main)\.log(?:\.\d+)?$/.test(one))) {
      const text = fs.readFileSync(path.join(dir, name), "utf8");
      append(lines, text.split("\n").map(parseBracketed).filter((line) => line?.at >= since).map((line) => ({ ...line, source: `mac:${name.replace(/\.\d+$/, "")}` })));
    }
    for (const event of await readTrail(dir, { sinceMs: since, untilMs: Infinity }).catch(() => [])) {
      const line = trailLine(event);
      if (line) lines.push({ ...line, at: Date.parse(event.ts), source: `mac:trail-${event.src ?? "?"}` });
    }
  }
  return lines;
}

const DEFAULT_STATE = () => path.join(process.env.XDG_STATE_HOME ?? path.join(os.homedir(), ".cache"), "tako-log-doctor", "seen.json");

export function readSeen(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return value?.v === 1 && value.seen && typeof value.seen === "object" ? { lastRun: value.lastRun ?? null, seen: new Map(Object.entries(value.seen)) } : null;
  } catch { return null; }
}

export function writeSeen(file, groups, previous, now = Date.now()) {
  const seen = new Map(previous?.seen ?? []);
  for (const entry of groups) if (!seen.has(entry.key)) seen.set(entry.key, now);
  // a signature not seen for 60 days is forgotten, so it is new again if it comes back
  for (const [key, at] of seen) if (now - at > 60 * 86_400_000 && !groups.some((entry) => entry.key === key)) seen.delete(key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ v: 1, lastRun: now, seen: Object.fromEntries(seen) }));
}

const stamp = (at) => new Date(at).toISOString().slice(5, 16).replace("T", " ");

export function formatTable(groups, { samples = 1 } = {}) {
  const rows = [];
  groups.forEach((entry, index) => {
    rows.push(`${String(index + 1).padStart(3)} ${String(entry.count).padStart(6)}  ${entry.level.padEnd(5)} ${entry.new ? "NEW " : "    "}${stamp(entry.first)} .. ${stamp(entry.last)}  ${entry.source}`);
    rows.push(`             ${entry.signature}`);
    if (entry.known) rows.push(`             known: ${entry.known}`);
    for (const sample of entry.samples.slice(0, samples)) if (sample !== entry.signature) rows.push(`             e.g. ${sample.slice(0, 200)}`);
  });
  return rows.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(HELP); return; }
  const since = parseWhen(args.since);
  const dirs = args.dirs.length ? args.dirs : defaultLogDirs();
  let lines = [], read;
  try { lines = await readLocal(dirs, since); read = `${lines.length} lines`; }
  catch (error) { read = `could not be read (${String(error?.message ?? error).split("\n")[0].slice(0, 120)})`; }
  const stateFile = args.state ?? DEFAULT_STATE();
  const previous = readSeen(stateFile);
  const grep = args.grep ? new RegExp(args.grep, "i") : null;
  let groups = rank(group(lines, { samples: Math.max(1, args.samples) }), previous?.seen ?? null);
  if (args.save) writeSeen(stateFile, groups, previous);
  groups = groups.filter((entry) => (args.all || entry.level !== "info") && entry.count >= args.min && (!grep || grep.test(entry.signature) || entry.samples.some((one) => grep.test(one))));
  if (args.json) { console.log(JSON.stringify(groups.slice(0, args.top), null, 2)); return; }
  console.log(`log doctor, since ${new Date(since).toISOString()}: this computer: ${read}`);
  console.log(previous ? `new since the last run (${new Date(previous.lastRun).toISOString()}) are marked NEW` : "first run: nothing to compare with yet");
  console.log(`${groups.length} signatures${groups.length > args.top ? `, the top ${args.top}` : ""}:\n`);
  console.log(formatTable(groups.slice(0, args.top), { samples: args.samples }));
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("scripts/log-doctor.mjs")) {
  main().catch((error) => { console.error(error?.message ?? error); process.exitCode = 1; });
}
