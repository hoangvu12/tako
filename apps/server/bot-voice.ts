// How bots sound: the rules every turn carries, and a last safety net on what a bot wrote.
import { isMentionBoundary, isMentionNameContinuation } from "../../packages/shared/mention-boundary.ts";
import { proseOnly } from "../../packages/shared/person-mention.ts";

/** Rules for every turn, whatever the engine or style: they ride with the talking-style guide in the stable half. */
export const VOICE_RULES = "\n\nIn every message you write (a chat, a routine's result, a report to a teammate):" +
  "\n- Never use em dashes. Use a comma, a period or a new line." +
  "\n- Never start with your own name or a label (\"Nova:\", \"Status update:\"). The app already shows who is talking." +
  "\n- Call the person \"you\", or by their name. Never \"@you\", \"the user\" or \"the human\"." +
  "\n- Talk, don't file a report: no \"No new work completed\", \"Next up is…\" or \"Same as the last check-in\". If nothing changed, say so in a few words only when they asked; otherwise send nothing." +
  "\n- When their reply is vague (a \"yes\" to a choice, a \"sure\"), never quote it back or sound impatient: take the most likely reading, do it, and name the reading in a few words. A choice that sends, spends, deletes or books something goes ahead only on a reply that clearly picks it; otherwise ask once, naming the options.\n";

type Edit = { start: number; end: number; text: string };

const URL_LIKE = /\b(?:https?|ftp|mailto|file):\S+|\bwww\.\S+/gi;

/** The text with code and links blanked, offsets kept: nothing in them is ever rewritten. */
function maskedProse(text: string): string {
  return proseOnly(text).replace(URL_LIKE, (url) => " ".repeat(url.length));
}

const LINE_LEAD = /^[ \t]*(?:[-*+>][ \t]+|\d+[.)][ \t]+)?[*_~]*$/;
const SENTENCE_END = /^[*_~]*[ \t]*(?:[.!?]+|$)/;
const AFTER_PUNCT = /[,;:"'“”‘’)\]]$/;
// words that take "you" as their object ("waiting on @you."); after any other word a closing tag is a call ("want it @you?")
const TAKES_YOU = /\b(?:on|for|to|with|from|by|at|about|of|than|like|behind|toward|towards|without|via|over|ask|asking|asked|tell|telling|told|need|needs|needed|thank|ping|pinging|let|help|show|send|give|remind|see|hear|tag|tagging|cc|leave|leaving|left|count|counting|trust)$/i;

function capitalizeAt(text: string, at: number): Edit | null {
  const match = /\p{Ll}/u.exec(text.slice(at, at + 1));
  return match ? { start: at, end: at + 1, text: match[0].toUpperCase() } : null;
}

/** "@you" as the person's tag, rewritten as plain words: "@you's" is "your", a leading or closing tag is dropped. */
function personTagEdits(text: string, prose: string): Edit[] {
  const edits: Edit[] = [];
  const pattern = /@you/gi;
  for (let hit = pattern.exec(prose); hit; hit = pattern.exec(prose)) {
    const at = hit.index;
    let end = at + 4;
    if (!isMentionBoundary(prose, at)) continue;
    const possessive = /^['’]s\b/i.exec(prose.slice(end));
    if (!possessive && isMentionNameContinuation(prose.slice(end))) continue;
    if (possessive) end += possessive[0].length;
    const lineStart = prose.lastIndexOf("\n", at - 1) + 1;
    const before = prose.slice(lineStart, at);
    const after = prose.slice(end, prose.indexOf("\n", end) === -1 ? undefined : prose.indexOf("\n", end));
    const capital = text[at + 1] === "Y";
    if (!possessive && LINE_LEAD.test(before)) {
      // a tag that opens the line is a call for attention: drop it and its comma
      const gap = /^[ \t]*[,:]?[ \t]*/.exec(after)![0].length;
      edits.push({ start: at, end: end + gap, text: "" });
      const cap = capitalizeAt(text, end + gap);
      if (cap) edits.push(cap);
      continue;
    }
    if (!possessive && SENTENCE_END.test(after) && (AFTER_PUNCT.test(before.trimEnd()) || !TAKES_YOU.test(before.trimEnd()))) {
      // a closing tag after the sentence's own words: drop it with the space before it
      const space = before.length - before.trimEnd().length;
      edits.push({ start: at - space, end, text: "" });
      continue;
    }
    const sentenceStart = /(?:^|[.!?][ \t]+)[*_~]*$/.test(before);
    const word = possessive ? "your" : "you";
    edits.push({ start: at, end, text: capital || sentenceStart ? word[0]!.toUpperCase() + word.slice(1) : word });
  }
  return edits;
}

const DASH = /[ \t]*(?:\u2014|(?<=\s)\u2013(?=\s))[ \t]*/g;

const RANGE_START = /\d\S*(?:\s?[ap]\.?m\.?)?\s*$/iu;
const RANGE_END = /^\p{Sc}?\d/u;

/** Em dashes (and a spaced en dash used as one) in prose, as a comma, or a list marker at a line's start. */
function dashEdits(prose: string): Edit[] {
  const edits: Edit[] = [];
  for (let hit = DASH.exec(prose); hit; hit = DASH.exec(prose)) {
    const start = hit.index, end = start + hit[0].length;
    const lineStart = prose.lastIndexOf("\n", start - 1) + 1;
    const before = prose.slice(lineStart, start);
    const next = prose[end];
    if (hit[0].includes("\u2013") && RANGE_START.test(before) && RANGE_END.test(prose.slice(end))) continue;
    if (before.trimEnd().endsWith("|") && next === "|") continue;
    if (!before.trim()) edits.push({ start, end, text: "- " });
    else if (next === undefined || next === "\n") edits.push({ start, end, text: "" });
    else if (/[,.;:!?(]$/.test(before.trimEnd()) || /^[,.;:!?)]/.test(next)) edits.push({ start, end, text: " " });
    else edits.push({ start, end, text: ", " });
  }
  return edits;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A leading "Name:" in the bot's own name, and a closing "- Name" sign-off. */
function selfNameEdits(text: string, prose: string, name: string): Edit[] {
  const clean = name.trim();
  if (!clean) return [];
  const edits: Edit[] = [];
  const own = escapeRegExp(clean);
  const lead = new RegExp(`^\\s*[*_]{0,2}${own}[*_]{0,2}\\s*[:\uFF1A][*_]{0,2}[ \\t]*`, "iu").exec(prose);
  if (lead && prose.slice(lead[0].length).trim()) {
    edits.push({ start: 0, end: lead[0].length, text: "" });
    const cap = capitalizeAt(text, lead[0].length);
    if (cap) edits.push(cap);
  }
  const sign = new RegExp(`\\n[ \\t]*(?:[-\u2013\u2014~]+[ \\t]*)${own}[.!]?[ \\t]*$`, "iu").exec(prose);
  if (sign && prose.slice(0, sign.index).trim()) edits.push({ start: sign.index, end: prose.length, text: "" });
  return edits;
}

/** What a bot wrote, with its own-name prefix, "@you" tags and em dashes rewritten outside code and links. */
export function cleanBotVoice(text: string, selfName: string): string {
  if (!text || !/[@\u2014\u2013:~-]/.test(text)) return text;
  const prose = maskedProse(text);
  const edits = [...selfNameEdits(text, prose, selfName), ...personTagEdits(text, prose), ...dashEdits(prose)].sort((a, b) => a.start - b.start || a.end - b.end);
  let out = "";
  let cursor = 0;
  for (const edit of edits) {
    if (edit.start < cursor) continue;
    out += text.slice(cursor, edit.start) + edit.text;
    cursor = edit.end;
  }
  out += text.slice(cursor);
  // a message that was only a tag keeps its words rather than vanishing
  return out.trim() ? out : text;
}
