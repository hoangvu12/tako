import { z } from "zod";

import { SIGNED_OUT } from "../engine-check.ts";
import { redactSecretsInText } from "../redact.ts";
import type { PermissionReviewer } from "../side-jobs.ts";
import { checkQuestion, type PermissionCheck } from "./check-question.ts";

export type CheckFailure = "too slow" | "signed out" | "unreadable answer" | "no model" | "error";

export type CheckResult =
  | { outcome: "allow"; why: string }
  | { outcome: "ask"; why: string; ruleToAllow?: string }
  | { outcome: "failed"; cause: CheckFailure; detail?: string };

const CHECK_LIMIT_MS = 10_000;
const RULE_MAX_CHARS = 1_000;
const DETAIL_MAX_CHARS = 300;
const NO_KEY = /\bsave an? .{1,40} API key\b|\bno .{1,40}\bkey\b|\bneeds a .{1,20} account\b|authentication required/i;

const CODE_FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/i;

const Answer = z.object({
  decision: z.enum(["allow", "ask"]),
  why: z.string().trim().min(1),
  rule: z.string().trim().max(RULE_MAX_CHARS).nullish(),
});

function readAnswer(text: string): CheckResult {
  let answer: z.infer<typeof Answer>;
  try {
    answer = Answer.parse(JSON.parse(text.trim().replace(CODE_FENCE, "$1")));
  } catch {
    return { outcome: "failed", cause: "unreadable answer" };
  }
  const { decision, why, rule } = answer;
  return decision === "allow" ? { outcome: "allow", why } : { outcome: "ask", why, ...(rule ? { ruleToAllow: rule } : {}) };
}

function failed(error: unknown): CheckResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    outcome: "failed",
    cause: SIGNED_OUT.test(message) || NO_KEY.test(message) ? "signed out" : "error",
    detail: redactSecretsInText(message).slice(0, DETAIL_MAX_CHARS),
  };
}

export async function checkStep(reviewer: PermissionReviewer | null, check: PermissionCheck, limitMs = CHECK_LIMIT_MS): Promise<CheckResult> {
  if (!reviewer) return { outcome: "failed", cause: "no model" };
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<CheckResult>((resolve) => {
    timer = setTimeout(() => {
      resolve({ outcome: "failed", cause: "too slow" });
      stop.abort();
    }, limitMs);
  });
  const ask = async () => reviewer.review(checkQuestion(check), { signal: stop.signal, timeoutMs: limitMs });
  const answered = ask().then(readAnswer, failed);
  try {
    return await Promise.race([answered, tooSlow]);
  } finally {
    clearTimeout(timer);
  }
}
