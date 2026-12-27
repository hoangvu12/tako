export const RULE_LISTS = ["askFirst", "neverAsk"] as const;

export type RuleList = (typeof RULE_LISTS)[number];

export const RULES_PER_LIST = 20;
export const RULE_MAX_CHARS = 1_000;

/** The person's own standing rules, in their words. Ask first wins over Never ask; both count only in Auto. */
export interface PermissionRules {
  askFirst: string[];
  neverAsk: string[];
}

export interface CardRuleField {
  /** Why Auto stopped this step: the second AI found a risk, the person's own Ask first rule covers it, or the check itself failed. */
  stoppedBy?: "second-ai" | "your-rule" | "unchecked";
  /** The person's Ask first rule that paused this step. */
  askFirstRule?: string;
  /** The Never ask rule that "Always allow" would save. Absent when none is offered. */
  ruleOffer?: string;
  /** The Never ask rule this card saved; `undone` once the person took it back, `wasThere` when the list already held it, so this card has nothing to take back. */
  ruleSaved?: { rule: string; undone?: true; wasThere?: true };
  /** The Never ask rule this went out under, with no card. */
  underRule?: string;
  notAskedBecause?: NotAskedBecause;
  /** In work the person didn't start: when the card stops waiting, as epoch milliseconds. */
  waitsUntil?: number;
}

export const cleanRule = (text: string): string => text.replace(/\s+/gu, " ").trim().slice(0, RULE_MAX_CHARS);

const sameRule = (a: string, b: string): boolean => cleanRule(a).toLowerCase() === cleanRule(b).toLowerCase();

const listOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : []).filter((rule): rule is string => typeof rule === "string").map(cleanRule).filter(Boolean).slice(0, RULES_PER_LIST);

export function rulesOf(value: unknown): PermissionRules {
  const saved = (value && typeof value === "object" ? value : {}) as Partial<Record<RuleList, unknown>>;
  return { askFirst: listOf(saved.askFirst), neverAsk: listOf(saved.neverAsk) };
}

export const ruleIn = (list: readonly string[], rule: string): string | undefined => list.find((one) => sameRule(one, rule));

export const listIsFull = (list: readonly string[]): boolean => list.length >= RULES_PER_LIST;

export function withRule(rules: PermissionRules, list: RuleList, text: string): PermissionRules {
  const rule = cleanRule(text);
  if (!rule || ruleIn(rules[list], rule)) return rules;
  return { ...rules, [list]: [...rules[list], rule].slice(-RULES_PER_LIST) };
}

export function withoutRule(rules: PermissionRules, list: RuleList, text: string): PermissionRules {
  return { ...rules, [list]: rules[list].filter((one) => !sameRule(one, text)) };
}

export function withRuleChanged(rules: PermissionRules, list: RuleList, from: string, to: string): PermissionRules {
  const rule = cleanRule(to);
  if (!rule) return withoutRule(rules, list, from);
  if (!sameRule(from, rule) && ruleIn(rules[list], rule)) return withoutRule(rules, list, from);
  return { ...rules, [list]: rules[list].map((one) => (sameRule(one, from) ? rule : one)) };
}

export type NotAskedBecause = "full-access" | "second-ai";
