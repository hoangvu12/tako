import { soundsUnfinished } from "./vad";

export const TURN_QUIET_MS = { asked: 0, sentence: 850, open: 1_200, thinking: 1_500, unfinished: 2_200 } as const;

export const THINKING_WORDS = 22;

const CLOSERS = `["'”’)\\]]*`;
const ASKED = new RegExp(`[?!？！]${CLOSERS}$`, "u");
const SENTENCE = new RegExp(`(?<!\\.)[.。]${CLOSERS}$`, "u");
const ANNOUNCES = /(?:^|[.?!]\s+)(?:(?:ok(?:ay)?|so|right|alright)[,\s]+)*(?:here'?s (?:the|my|what|an?|how)\b|i(?:'ve| have| got) (?:an?|two|three|four|five|some|a few|\d+) (?:ideas?|thoughts?|things?|questions?|options?)\b|i(?: want(?: you)? to| wanna|'d like to) (?:workshop|brainstorm|think through|talk (?:through|about)|run (?:something|an? idea|this))\b|let me (?:think|explain)\b|(?:the|my) (?:idea|plan|thinking|question) is\b)[^.?!:]{0,40}[.:]?$/iu;

export function turnQuietMs(said: string): number {
  const text = said.trim();
  if (!text || soundsUnfinished(text) || text.endsWith(":") || ANNOUNCES.test(text)) return TURN_QUIET_MS.unfinished;
  if (ASKED.test(text)) return TURN_QUIET_MS.asked;
  const long = text.split(/\s+/).length >= THINKING_WORDS;
  if (SENTENCE.test(text)) return long ? TURN_QUIET_MS.thinking : TURN_QUIET_MS.sentence;
  return long ? TURN_QUIET_MS.thinking : TURN_QUIET_MS.open;
}
