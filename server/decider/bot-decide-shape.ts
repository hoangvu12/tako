import { jevRequestBody } from "./jev.ts";
import type { DeciderQuestion } from "./types.ts";

/** Measured in UTF-8 bytes. */
export const BOT_DECIDE_MAX_BODY_BYTES = 64 * 1024;
export const BOT_DECIDE_MAX_STATE_BYTES = 24_000;
/** A bot's own question (`decide` tool): generous, but bounded. */
export const BOT_DECIDE_LIMITS = { questions: 8, options: 20, levels: 10, id: /^[A-Za-z0-9_.-]{1,64}$/, instructions: 1_000, meaning: 300 } as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const shortText = (value: unknown, max: number): boolean => typeof value === "string" && value.trim().length > 0 && value.length <= max;

function botQuestionFits(id: string, question: DeciderQuestion): boolean {
  const limits = BOT_DECIDE_LIMITS;
  if (!limits.id.test(id) || !shortText(question.instructions, limits.instructions)) return false;
  if (question.type === "choice") {
    const entries = Object.entries(question.options ?? {});
    return entries.length >= 2 && entries.length <= limits.options && entries.every(([key, meaning]) => limits.id.test(key) && shortText(meaning, limits.meaning));
  }
  if (question.type === "score") return Array.isArray(question.levels) && question.levels.length >= 2 && question.levels.length <= limits.levels && question.levels.every((level) => shortText(level, limits.meaning));
  if (question.type !== "yesno") return false;
  const criteria = question.criteria;
  return criteria === undefined || (isRecord(criteria) && Object.keys(criteria).every((key) => key === "yes" || key === "no") &&
    Object.values(criteria).every((text) => text === undefined || shortText(text, limits.meaning)));
}

export function botDecideFits(state: unknown, questions: Record<string, DeciderQuestion>): boolean {
  try {
    const ids = Object.keys(questions);
    if (ids.length < 1 || ids.length > BOT_DECIDE_LIMITS.questions || !ids.every((id) => botQuestionFits(id, questions[id]!))) return false;
    if (!(typeof state === "string" ? state.trim().length > 0 : isRecord(state) || Array.isArray(state))) return false;
    return Buffer.byteLength(JSON.stringify(state)) <= BOT_DECIDE_MAX_STATE_BYTES &&
      Buffer.byteLength(JSON.stringify(jevRequestBody(state, questions))) <= BOT_DECIDE_MAX_BODY_BYTES;
  } catch {
    return false;
  }
}
