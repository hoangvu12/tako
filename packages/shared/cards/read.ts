import { isRecord } from "../json.ts";
import { CardRefusal, type Money, type Rating, type Source, type Sourced } from "./card.ts";

export const isGiven = (value: unknown): boolean => value !== undefined && value !== null;

export function readFields<Name extends string>(value: unknown, names: readonly Name[], at: string): Partial<Record<Name, unknown>> {
  if (!isRecord(value)) throw new CardRefusal(`${at}: must be an object.`);
  const unknown = Object.keys(value).find((key) => !(names as readonly string[]).includes(key));
  if (unknown !== undefined) throw new CardRefusal(`${at}: has no field "${unknown}".`);
  return value as Partial<Record<Name, unknown>>;
}

export function readList(value: unknown, at: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length === 0) throw new CardRefusal(`${at}: give a list with at least one.`);
  if (value.length > max) throw new CardRefusal(`${at}: at most ${max}; show the best ones.`);
  return value;
}

export function needed<Value>(value: Value | undefined, at: string): Value {
  if (value === undefined) throw new CardRefusal(`${at}: is required.`);
  return value;
}

export function readText(value: unknown, at: string, max: number): string | undefined {
  if (!isGiven(value)) return undefined;
  if (typeof value !== "string") throw new CardRefusal(`${at}: must be text.`);
  const tidy = value.trim().replace(/\s+/gu, " ");
  return (tidy.length > max ? cutOnWholeCharacters(tidy, max) : tidy) || undefined;
}

function cutOnWholeCharacters(text: string, max: number): string {
  let kept = "";
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) {
    if (kept.length + segment.length > max) break;
    kept += segment;
  }
  return kept.trimEnd();
}

export function readOneOf<Choice extends string>(value: unknown, at: string, choices: readonly Choice[]): Choice | undefined {
  const text = readText(value, at, 40);
  if (text === undefined) return undefined;
  if (!(choices as readonly string[]).includes(text)) throw new CardRefusal(`${at}: must be one of ${choices.join(", ")}.`);
  return text as Choice;
}

export function readHttps(value: unknown, at: string): string | undefined {
  if (!isGiven(value)) return undefined;
  const url = typeof value === "string" && value.length <= 2_048 ? URL.parse(value.trim()) : null;
  if (url?.protocol !== "https:" || url.username || url.password) throw new CardRefusal(`${at}: must be an https address.`);
  return url.href;
}

export function readNumber(value: unknown, at: string, { min, max = Number.MAX_SAFE_INTEGER, whole = false }: { min: number; max?: number; whole?: boolean }): number | undefined {
  if (!isGiven(value)) return undefined;
  if (typeof value !== "number" || !(value >= min && value <= max) || (whole && !Number.isInteger(value))) {
    throw new CardRefusal(`${at}: must be a ${whole ? "whole " : ""}number ${max === Number.MAX_SAFE_INTEGER ? `from ${min}` : `from ${min} to ${max}`}.`);
  }
  return value;
}

export function readMoney(value: unknown, at: string): Money | undefined {
  if (!isGiven(value)) return undefined;
  const { amount, currency } = readFields(value, ["amount", "currency"], at);
  if (typeof currency !== "string" || !/^[a-z]{3}$/iu.test(currency)) throw new CardRefusal(`${at}.currency: must be a three-letter code such as USD.`);
  return { amount: needed(readNumber(amount, `${at}.amount`, { min: 0 }), `${at}.amount`), currency: currency.toUpperCase() };
}

export function readRating(value: unknown, at: string): Rating | undefined {
  if (!isGiven(value)) return undefined;
  const fields = readFields(value, ["value", "count"], at);
  const count = readNumber(fields.count, `${at}.count`, { min: 0, whole: true });
  return { value: needed(readNumber(fields.value, `${at}.value`, { min: 0, max: 5 }), `${at}.value`), ...(count !== undefined ? { count } : {}) };
}

export const SOURCE_FIELDS = '{name, url, read_at?}, read_at being when you read it, if not just now, like "2026-12-25T19:40:00Z"';

const DATE_AND_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/u;

export function readTime(value: unknown, at: string): number {
  const time = typeof value === "string" && DATE_AND_TIME.test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(time)) throw new CardRefusal(`${at}: must be a full date and time with its zone, like "2026-12-25T19:40:00Z".`);
  return time;
}

export function readSource(value: unknown, at: string, now: number): Source | undefined {
  if (!isGiven(value)) return undefined;
  const fields = readFields(value, ["name", "url", "read_at"], at);
  return {
    name: needed(readText(fields.name, `${at}.name`, 80), `${at}.name`),
    url: needed(readHttps(fields.url, `${at}.url`), `${at}.url`),
    readAt: isGiven(fields.read_at) ? readTime(fields.read_at, `${at}.read_at`) : now,
  };
}

export function withSource<Fact extends object>(fact: Fact | undefined, source: Source | undefined, at: string): Sourced<Fact> | undefined {
  if (!fact) return undefined;
  if (!source) throw new CardRefusal(`${at}: needs the source it was read on. Add source, or leave ${at} out.`);
  return { ...fact, source };
}

export const moneyText = ({ amount, currency }: Money, locale: string): string =>
  new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);

export function withoutUndefined<Value extends object>(value: Value): { [Key in keyof Value as undefined extends Value[Key] ? never : Key]: Value[Key] } & { [Key in keyof Value as undefined extends Value[Key] ? Key : never]?: Exclude<Value[Key], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as ReturnType<typeof withoutUndefined<Value>>;
}
