import { z } from "zod";

import { SIGNED_OUT } from "../engine-check.ts";
import { redactSecretsInText } from "../redact.ts";
import type { PermissionReviewer } from "../side-jobs.ts";
import { cleanRule, ruleIn, RULE_MAX_CHARS } from "../../../packages/shared/permission-rules.ts";
import { checkQuestion, type PermissionCheck } from "./check-question.ts";

export type CheckFailure = "too slow" | "signed out" | "unreadable answer" | "no model" | "error";

export type CheckResult =
  | { outcome: "allow"; why: string; underRule?: string }
  | { outcome: "block"; why: string; ruleToAllow?: string }
  | { outcome: "ask-first"; why: string; askFirstRule: string }
  | { outcome: "failed"; cause: CheckFailure; detail?: string };

const CHECK_LIMIT_MS = 10_000;
const CHECKS_AT_ONCE = 5;
const DETAIL_MAX_CHARS = 300;
const NO_KEY = /\bsave an? .{1,40} API key\b|\bno .{1,40}\bkey\b|\bneeds a .{1,20} account\b|authentication required/i;

const CODE_FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/i;

const Answer = z.object({
  decision: z.enum(["allow", "block"]),
  why: z.string().trim().min(1),
  rule: z.string().trim().max(RULE_MAX_CHARS).nullish(),
  matchedRule: z.string().nullish(),
});

function readAnswer(text: string, check: Pick<PermissionCheck, "askFirstRules" | "neverAskRules">): CheckResult {
  let answer: z.infer<typeof Answer>;
  try {
    answer = Answer.parse(JSON.parse(text.trim().replace(CODE_FENCE, "$1")));
  } catch {
    return { outcome: "failed", cause: "unreadable answer" };
  }
  const { decision, why, rule, matchedRule } = answer;
  const askFirstRule = matchedRule ? ruleIn(check.askFirstRules, matchedRule) : undefined;
  if (askFirstRule) return { outcome: "ask-first", why, askFirstRule };
  if (decision === "allow") {
    const underRule = matchedRule ? ruleIn(check.neverAskRules, matchedRule) : undefined;
    if (matchedRule?.trim() && !underRule) return { outcome: "block", why };
    return { outcome: "allow", why, ...(underRule ? { underRule } : {}) };
  }
  const ruleToAllow = rule ? cleanRule(rule) : "";
  return { outcome: "block", why, ...(ruleToAllow ? { ruleToAllow } : {}) };
}

function failed(error: unknown): CheckResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    outcome: "failed",
    cause: SIGNED_OUT.test(message) || NO_KEY.test(message) ? "signed out" : "error",
    detail: redactSecretsInText(message).slice(0, DETAIL_MAX_CHARS),
  };
}

let running = 0;
const waiting: Array<() => void> = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running < CHECKS_AT_ONCE) running += 1;
  else await new Promise<void>((start) => { waiting.push(start); });
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

export async function checkStep(reviewer: PermissionReviewer | null, check: PermissionCheck, limitMs = CHECK_LIMIT_MS): Promise<CheckResult> {
  if (!reviewer) return { outcome: "failed", cause: "no model" };
  return inTurn(async () => {
    const first = await runCheck(reviewer, check, limitMs);
    return first.outcome === "failed" ? runCheck(reviewer, check, limitMs) : first;
  });
}

async function runCheck(reviewer: PermissionReviewer, check: PermissionCheck, limitMs: number): Promise<CheckResult> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<CheckResult>((resolve) => {
    timer = setTimeout(() => {
      resolve({ outcome: "failed", cause: "too slow" });
      stop.abort();
    }, limitMs);
  });
  const ask = async () => reviewer.review(checkQuestion(check), { signal: stop.signal, timeoutMs: limitMs });
  const answered = ask().then((text) => readAnswer(text, check), failed);
  try {
    return await Promise.race([answered, tooSlow]);
  } finally {
    clearTimeout(timer);
  }
}
