import { offersSignIn } from "@/lib/engine-needs";
import { statusActivity } from "@/lib/activity-runs";
import { t } from "@/lib/i18n";
import { peerLine } from "@/lib/peer-message";
import { isReceipt } from "@/lib/receipts";
import type { LocaleKey } from "@/locales";
import type { InstanceInfo, Message } from "@/state/store";
import { failedTurnCause, type BrowserBlocker } from "../../../../packages/shared/failed-turn";
import { isCancelledTranscriptRow } from "../../../../packages/shared/client-cancel";
import { freeFallback } from "../../../../packages/shared/ai-ranking";
import { errorKind, rowFailureKind, type ErrorKind, type FailureKind } from "../../../../packages/shared/failure-plan";
import { failureOf, type UsageReason } from "../../../../packages/shared/usage-signals";
import { providerReason } from "../../../../packages/shared/provider-reason";
import { rawDetailIn } from "../../../../packages/shared/raw-detail";

export type FailedReplyKind = FailureKind;

export function isFailedReply(message: Message): boolean {
  const tool = message.tool;
  return message.kind === "activity" && Boolean(tool) && failedTurnCause(tool!.name) !== null && !tool!.partial && !isCancelledTranscriptRow(message);
}

export function isUnansweredTurn(message: Message): boolean {
  return Boolean(message.tool?.rescue?.over);
}

export function isFoldableNotice(message: Message): boolean {
  const status = statusActivity(message);
  return status !== null && status.kind !== "stopped" && !message.tool?.rescue;
}

export const FAILED_REPLY_STALE_MS = 24 * 60 * 60 * 1000;

export function isStaleFailure(message: Message, now = Date.now()): boolean {
  return Boolean(message.tool?.resolvedAt) || now - message.at > FAILED_REPLY_STALE_MS;
}

export function trailingRows(messages: readonly Message[], scan = 200, now = Date.now()): { failures: Message[]; notices: Message[] } {
  const settled = new Set<string>();
  const failures: Message[] = [];
  const notices: Message[] = [];
  for (let i = messages.length - 1; i >= 0 && i >= messages.length - scan; i -= 1) {
    const m = messages[i]!;
    if (m.role === "user" && !peerLine(m)) break;
    if (isReceipt(m) || m.kind === "digest" || m.kind === "compaction" || m.kind === "call") continue;
    const who = m.from?.botId ?? "";
    if (settled.has(who)) continue;
    if (isFoldableNotice(m)) { notices.push(m); continue; }
    settled.add(who);
    if ((isFailedReply(m) || isUnansweredTurn(m)) && !isStaleFailure(m, now)) failures.push(m);
  }
  return { failures: failures.reverse(), notices: notices.reverse() };
}

const RESTART_DID = /\bafter it already (.+?); not resumed\b/;

const OLD_IMAGE = /^The VPS container uses an incompatible or untrusted Tako image\b/i;

export function currentFailureWords(text: string): string {
  if (OLD_IMAGE.test(text.trim())) return t("failedReply.computerOutdated");
  return text;
}

export function restartAlreadyDid(cause: string): string | null {
  return RESTART_DID.exec(cause)?.[1]?.trim() || null;
}

const FREE_BACKUP_DOWN: ReadonlySet<ErrorKind> = new Set(["out_of_credit", "usage_limit", "busy", "no_reply", "model", "ai_setup", "other"]);

export function failedReplyKind(tool: NonNullable<Message["tool"]>, engine: InstanceInfo | undefined, ownAi = false): FailedReplyKind {
  let kind = rowFailureKind(tool);
  if (kind === "signed_out" && (engine?.access === "api" || engine?.access === "custom")) kind = "key_rejected";
  if (kind === "signed_out" && engine?.snapshot?.state === "available" && engine.snapshot.authenticated !== false) kind = "other";
  if (kind === "no_ai" && ownAi) kind = "other";
  return !ownAi && FREE_BACKUP_DOWN.has(errorKind(kind)) && (!engine || freeFallback(engine)) ? "no_ai" : kind;
}

const ENGINE_EXITS: ReadonlySet<UsageReason> = new Set(["cli_exit_early", "crashed"]);

export function plainFailureWords(cause: string): string | null {
  const kind = errorKind(rowFailureKind({ name: cause, reason: ENGINE_EXITS.has(failureOf(cause).reason) ? "cli_exit" : undefined }));
  return kind === "busy" || kind === "no_reply" ? t(WORDS[kind], { engine: t("failedReply.yourAi") }) : null;
}

const DRIVER_QUOTED_PROVIDER_WORDS = /\b(?:says|error): "([^"]+)"/;
const BARE_FAILED = /^[\w .-]{0,30}\bfailed$/i;
const OPENAI_NO_BODY = /^status code \(no body\)$/i;
const JS_ERROR_NAME = /^(?:Type|Reference|Syntax|Range)Error\b/;
const SIGN_IN_WORDS = /\b(?:log(?:ged)? ?(?:in|out)|login|sign(?:ed)? ?(?:in|out)|oauth|unauthori[sz]ed|authenticat\w*|(?:token|session|credentials?) (?:has |have |is )?(?:expired|invalid|revoked))\b/i;
const MODEL_WORD = /\bmodels?\b/i;
const KINDS_WITHOUT_OWN_CAUSE: ReadonlySet<ErrorKind> = new Set(["other", "model"]);

export type EngineRefusal = { words: string; setting?: "model" | "sign_in" };

export function engineRefusal(kind: FailedReplyKind, cause: string): EngineRefusal | null {
  if (!KINDS_WITHOUT_OWN_CAUSE.has(errorKind(kind))) return null;
  const words = providerReason(DRIVER_QUOTED_PROVIDER_WORDS.exec(cause)?.[1] ?? cause);
  if (!words || rawDetailIn(words) || [BARE_FAILED, OPENAI_NO_BODY, JS_ERROR_NAME].some((pattern) => pattern.test(words))) return null;
  const setting = SIGN_IN_WORDS.test(words) ? "sign_in" : MODEL_WORD.test(words) || errorKind(kind) === "model" ? "model" : undefined;
  return setting ? { words, setting } : { words };
}

const PRIORITY: ErrorKind[] = ["repeating", "no_ai", "signed_out", "account_check", "key_rejected", "ai_setup", "folder", "out_of_credit", "plan", "usage_limit", "refused", "model", "region", "chat_full", "computer",
  "interrupted", "busy", "no_reply", "other"];

export function mostActionable<T extends { kind: FailedReplyKind }>(items: readonly T[]): T | undefined {
  return [...items].sort((a, b) => PRIORITY.indexOf(errorKind(a.kind)) - PRIORITY.indexOf(errorKind(b.kind)))[0];
}

const WORDS: Record<Exclude<ErrorKind, "signed_out" | "computer" | "repeating">, LocaleKey> = {
  account_check: "failedReply.accountCheck",
  key_rejected: "failedReply.keyRejected",
  plan: "failedReply.plan",
  folder: "failedReply.folder",
  out_of_credit: "failedReply.credits",
  usage_limit: "failedReply.usageLimit",
  busy: "failedReply.busy",
  no_reply: "failedReply.noReply",
  model: "failedReply.model",
  region: "failedReply.region",
  chat_full: "failedReply.context",
  ai_setup: "failedReply.cliMissing",
  no_ai: "failedReply.noAi",
  interrupted: "failedReply.restarted",
  refused: "failedReply.refused",
  other: "failedReply.other",
};

export function failedReplyDetail(kind: FailedReplyKind, engineName: string, onServer: boolean, ownKeys: string | null = null): string {
  const named = errorKind(kind);
  if (named === "key_rejected" && ownKeys) return t("failedReply.keyRejectedOwn", { engine: engineName, command: ownKeys });
  if (named === "signed_out") return t(onServer ? "failedReply.signedOutServer" : "failedReply.signedOutHere", { engine: engineName });
  if (kind === "claude_update") return t("chat.claudeUpdate.offer");
  if (named === "computer" || named === "repeating") return t("error.plain.generic");
  return t(WORDS[named], { engine: engineName });
}

export function failurePreviewLine(tool: NonNullable<Message["tool"]>, engine: InstanceInfo | undefined): string {
  const kind = failedReplyKind(tool, engine, true);
  if (kind === "blocker" && tool.blocker) return blockerDetail(tool.blocker);
  return failedReplyDetail(kind, engine?.displayName ?? t("failedReply.yourAi"), false, ownKeyCommand(engine));
}

/** An AI that keeps its own keys (Hermes, pi, a custom agent): a key saved in Tako's Settings never reaches it, so a
 * key it turns down is changed with its own command. */
export function ownKeyCommand(engine: InstanceInfo | undefined): string | null {
  const command = engine?.access === "custom" ? engine.install?.signInCommand?.trim() : undefined;
  return command && !/\s(?:in|on) (?:Settings|the server)\b/.test(command) ? command : null;
}

export function blockerDetail(blocker: BrowserBlocker): string {
  const site = blocker.site ?? "";
  if (blocker.kind === "loop") return site ? t("chat.blocker.loopOn", { site }) : t("chat.blocker.loop");
  return t(blocker.kind === "credentials" ? "chat.blocker.credentials" : blocker.kind === "credit" ? "chat.blocker.credit" : "chat.blocker.blocked", { site: site || t("chat.blocker.theSite") });
}

export function failedReplyTitle(names: readonly string[], group: boolean): string {
  const unique = [...new Set(names.filter(Boolean))];
  if (!group || unique.length === 0) return t("failedReply.title");
  if (unique.length === 1) return t("failedReply.titleOne", { name: unique[0]! });
  if (unique.length === 2) return t("failedReply.titleTwo", { first: unique[0]!, second: unique[1]! });
  return t("failedReply.titleMore", { first: unique[0]!, second: unique[1]!, count: unique.length - 2 });
}

export function canOfferSignIn(kind: FailedReplyKind, engine: InstanceInfo | undefined): boolean {
  return kind === "signed_out" && offersSignIn(engine);
}

export function ownAiInstead(instances: readonly InstanceInfo[]): InstanceInfo | undefined {
  const ready = instances.filter((instance) => !freeFallback(instance) && instance.snapshot.state === "available"
    && instance.snapshot.authenticated !== false && Boolean(instance.models.default));
  return ready.find((instance) => instance.access === "api") ?? ready[0];
}
