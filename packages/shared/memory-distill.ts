// What an import keeps of another app's memory: durable facts about the person, their projects, preferences, people
// and standing instructions. The first pass is rules, here: noise is dropped (secrets, tool output, chatter, old
// one-off reminders, repeats and near-repeats), short durable lines are kept up to a cap, and what is long or over the
// cap is set aside in an unverified topic of its own, word for word (apps/server/import-distill.ts). Pure text.

/** Notes a moved bot's notebook starts with, and facts one import adds to About me. */
export const NOTEBOOK_CAP = 40;
export const ABOUT_ME_CAP = 25;
/** A line longer than this is a passage, not a note: the engine condenses it. */
export const NOTE_MAX_CHARS = 280;
/** What is set aside, per bot, goes in chunks of at most this many characters. */
export const DISTILL_CHUNK_CHARS = 4_000;
/** A dated one-off (a reminder, a meeting) older than this is history, not memory. */
export const STALE_DAYS = 60;

export type NoiseReason = "empty" | "secret" | "output" | "chatter" | "stale" | "placeholder";

const CHATTER = /^(?:ok(?:ay)?|k|done|thanks?(?: you)?|ty|sure|got it|on it|will do|working on it|noted|sounds good|yes|no|nope|yep|cool|great|perfect|hi|hello|hey)\b[\s.!]*$/i;
const TRANSIENT = /^(?:today|tonight|this (?:morning|afternoon|evening)|right now|just now|currently)\b.*\b(?:i'?m|i am|we'?re|working|doing|looking|checking|running|trying)\b/i;
const ONE_OFF = /\b(?:remind(?:er)?|meeting|call|appointment|deadline|due|tomorrow|tonight|booked?)\b/i;
const SECRET = /«redacted|\[redacted|\bpassword\s*[:=]|\b(?:api[_ -]?key|token|secret)\s*[:=]\s*\S|\b(?:key|token|password) is\s+\S{12,}/i;
const PLACEHOLDER = /^(?:_?\(.*\)_?|_.*_|\[.*\]|<.*>|tbd|todo|n\/a|none|-|\.\.\.)$|^(?:what|who|how|why)\b.*\?\)?_?$/i;
const DATE = /\b(20\d{2})-(\d{2})-(\d{2})\b/;

/** Why a line is noise, or null when it may be a memory. */
export function noiseReason(line: string, now = Date.now()): NoiseReason | null {
  const text = line.trim();
  if (text.length < 4 || !/\p{L}{2}/u.test(text)) return "empty";
  if (SECRET.test(text)) return "secret";
  if (PLACEHOLDER.test(text)) return "placeholder";
  if (CHATTER.test(text) || TRANSIENT.test(text)) return "chatter";
  // tool output and file dumps: code, JSON, logs, stack traces, shell lines, paths
  if (/^(?:```|\$ |> |[{[]\s*"|at \S+ \(|Traceback|error:|warn(?:ing)?:|\d{2}:\d{2}:\d{2})/i.test(text)) return "output";
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  if (letters / text.length < 0.5) return "output";
  if (/^(?:\S*[\\/]\S*\s*){3,}$/.test(text) || /^https?:\/\/\S+$/.test(text)) return "output";
  const date = DATE.exec(text);
  if (date && ONE_OFF.test(text)) {
    const at = Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]));
    if (Number.isFinite(at) && now - at > STALE_DAYS * 86_400_000) return "stale";
  }
  return null;
}

const words = (line: string) => line.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((word) => word.length > 1 || /\p{N}/u.test(word));

/** Whether a line adds nothing to a known one: all its words and numbers are there, and it is no mere fragment. */
function repeats(line: string, known: string): boolean {
  const said = new Set(words(line));
  const there = new Set(words(known));
  if (!said.size || [...said].some((word) => !there.has(word))) return false;
  return said.size >= 4 || said.size / there.size >= 0.8;
}

export interface Distilled {
  /** Short durable lines, each once, at most the cap. */
  keep: string[];
  /** Passages and what was over the cap, for the engine to condense. */
  later: string[];
  /** Noise, repeats and near-repeats left out. */
  dropped: number;
}

/** The rules pass over a list of remembered lines, in their order. `seen` holds lines already kept elsewhere (About me,
 * another list), so the same fact is not kept twice across them. */
export function distillLines(lines: readonly string[], options: { cap: number; now?: number; seen?: string[] }): Distilled {
  const kept: string[] = [];
  const later: string[] = [];
  const known = options.seen ?? [];
  let dropped = 0;
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (noiseReason(line, options.now) || [...known, ...kept, ...later].some((other) => repeats(line, other))) {
      dropped += 1;
      continue;
    }
    if (line.length > NOTE_MAX_CHARS || kept.length >= options.cap) later.push(line);
    else kept.push(line);
  }
  known.push(...kept);
  return { keep: kept, later, dropped };
}

/** A line in pieces of at most `max` characters, cut between words where it can be. */
function pieces(line: string, max: number): string[] {
  const out: string[] = [];
  let rest = line;
  while (rest.length > max) {
    const space = rest.lastIndexOf(" ", max);
    const at = space > 0 ? space : max;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).trimStart();
  }
  return [...out, rest];
}

/** Text to set aside, whole, in chunks one request can carry; only noise lines are left out. */
export function distillChunks(parts: readonly string[], now = Date.now()): string[] {
  const chunks: string[] = [];
  let current = "";
  const lines = parts.flatMap((part) => part.split(/\r?\n/)).map((line) => line.trimEnd())
    .filter((line) => line.trim() && (line.trim().startsWith("#") || !noiseReason(line.replace(/^\s*(?:[-*]|\d+[.)])\s+/, ""), now)));
  for (const piece of lines.flatMap((line) => pieces(line, DISTILL_CHUNK_CHARS))) {
    if (current.length + piece.length + 1 > DISTILL_CHUNK_CHARS) {
      chunks.push(current);
      current = "";
    }
    current += `${current ? "\n" : ""}${piece}`;
  }
  if (current.trim() && /\p{L}/u.test(current.replace(/^#.*$/gm, ""))) chunks.push(current);
  return chunks.filter((chunk) => /\p{L}/u.test(chunk.replace(/^#.*$/gm, "")));
}
