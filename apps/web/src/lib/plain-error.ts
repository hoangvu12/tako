import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { requestTooLargeModel } from "../../../../packages/shared/request-too-large";
import { isStaleChunkError, STALE_CHUNK } from "./stale-chunks";

const UNREACHABLE = /^(?:TypeError:\s*)?(?:Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed|fetch failed)$/i;
const TIMED_OUT = /^(?:TimeoutError:\s*)?(?:The operation was aborted due to timeout|signal timed out|The operation timed out\.?)$/i;
const ABORTED = /^(?:AbortError:\s*)?(?:The operation was aborted\.?|This operation was aborted\.?|The user aborted a request\.?|signal is aborted without reason|Aborted\.?)$/i;
const PROGRAMMER = /\bCannot read properties of (?:undefined|null)\b|\b(?:undefined|null) is not an object\b|\bMaximum call stack size exceeded\b|^[\w$]+(?:\.[\w$]+)*(?:\(\.\.\.\))? is (?:not a function|not iterable|not a constructor|not defined|undefined|null)\.?$/;

const TECHNICAL: RegExp[] = [
  UNREACHABLE,
  TIMED_OUT,
  ABORTED,
  STALE_CHUNK,
  PROGRAMMER,
  /^\d{3}(?: [A-Za-z][\w '-]*)?$/,
  /[{[]\s*"[\w$-]+"\s*:/,
  /\n\s+at \S/,
  /^[A-Z][a-z]+Error: /,
  /\b(?:E(?:CONNRESET|CONNREFUSED|CONNABORTED|NOTFOUND|AI_AGAIN|TIMEDOUT|PIPE|ACCES|PERM|NOENT|ADDRINUSE|HOSTUNREACH|NETUNREACH)|ERR_[A-Z_]{3,})\b/,
  /^(?:[\w-]+ ){0,2}(?:API Error|HTTP|status(?: code)?)[:\s]+\d{3}\b/i,
  /Unexpected token .* in JSON|is not valid JSON|Unexpected end of JSON input/,
  /^\S+(?: \S+){0,2} exited (?:with code )?(?:-?\d+|null|SIG[A-Z0-9]+)\b/,
  /^[a-z]+(?:_[a-z0-9]+)+$/,
  /^Internal error\b/i,
  /^Invalid snapshot: /,
  /^provider (?:stream|returned|reasoning|tool calls)\b/i,
  /^[\s\S]{280,}$/,
];

const KINDS: Array<[RegExp, LocaleKey]> = [
  [STALE_CHUNK, "error.plain.updated"],
  [UNREACHABLE, "error.plain.unreachable"],
  [ABORTED, "error.plain.timeout"],
  [/\b429\b|rate.?limit|too many requests/i, "error.plain.rateLimited"],
  [/overloaded|\b529\b|\b503\b|capacity|service unavailable/i, "error.plain.busy"],
  [/ECONNRESET|ECONNREFUSED|ECONNABORTED|EPIPE|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|socket hang up|connection (?:reset|refused)/i, "error.plain.connection"],
  [/timeout|timed out|ETIMEDOUT/i, "error.plain.timeout"],
  [/\b(?:EACCES|EPERM)\b/, "error.plain.permission"],
  [/\b40[13]\b|unauthori[sz]ed|forbidden/i, "error.plain.access"],
  [/\b404\b|not found|ENOENT/i, "error.plain.notFound"],
  [/\b413\b|too large/i, "error.plain.tooLarge"],
  [/\b5\d\d\b|internal server error|bad gateway/i, "error.plain.server"],
];

export function isTechnicalError(raw: string): boolean {
  const text = raw.trim();
  return Boolean(text) && TECHNICAL.some((pattern) => pattern.test(text));
}

const STATUS_PREFIX = /^(?:[\w-]+ ){0,2}(?:API Error|HTTP|status(?: code)?)[:\s]+\d{3}\b[\s:.-]*/i;

const REASON_PHRASE = /^(?:[A-Z][a-z]+ ?){1,4}\.?$/;

export function providerSentence(raw: string): string | undefined {
  const text = raw.trim();
  const rest = text.replace(STATUS_PREFIX, "").trim();
  return rest !== text && /[A-Za-z]+\s+[A-Za-z]+/.test(rest) && !REASON_PHRASE.test(rest) && !isTechnicalError(rest) ? rest : undefined;
}

export function plainErrorLine(raw: string): string | undefined {
  const tooLargeFor = requestTooLargeModel(raw);
  if (tooLargeFor) return t("chat.error.requestTooLarge", { model: tooLargeFor });
  if (!isTechnicalError(raw)) return undefined;
  const text = raw.trim();
  const rest = providerSentence(text);
  if (rest) return rest;
  const key = KINDS.find(([pattern]) => pattern.test(text))?.[1] ?? "error.plain.generic";
  return t(key);
}

const RAW_FOR_PEOPLE: RegExp[] = [
  /\b(?:https?|file|wss?|blob|chrome-extension|app):\/\/\S/i,
  /(?:^|[\s(/@])[\w.@~-]*\/[\w./@~-]*\.(?:m?jsx?|cjs|tsx?|css|map|json|node|wasm)\b/i,
  /\bnode_modules\b|\/@(?:fs|id|vite)\//,
  /^[\w.]*Error$/,
];
const STACKED = /\n\s+at \S/;
const IPC_PREFIX = /^Error invoking remote method '[^']*': (?:\w*Error: )?/;

function rawTextOf(reason: unknown): string {
  if (typeof reason === "string") return reason;
  if (reason instanceof Error) return reason.message;
  if (reason && typeof reason === "object") {
    const { message, error } = reason as { message?: unknown; error?: unknown };
    if (typeof message === "string") return message;
    if (typeof error === "string") return error;
    if (error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string") return (error as { message: string }).message;
  }
  return "";
}

const SERVER_REFUSALS: Array<[RegExp, LocaleKey]> = [
  [/^the message being replied to is no longer available$/i, "chat.error.replyGone"],
  [/^body too large$/i, "error.plain.tooLarge"],
  [/^nothing is waiting on an answer in this conversation$/i, "error.plain.cardClosed"],
  [/^the request is no longer open\.$/i, "error.plain.cardClosed"],
  [/^this request has already settled$/i, "error.plain.cardClosed"],
  [/^this (?:credential request|(?:model|profile|routine) confirmation card) is no longer available$/i, "error.plain.cardClosed"],
  [/^that (?:card|widget) is not in this conversation\.$/i, "error.plain.cardClosed"],
  [/^no such card(?: in this chat\.)?$/i, "error.plain.cardClosed"],
  [/^this sign-in request was already answered(?: in the chat)?$/i, "error.plain.cardAnswered"],
  [/^this question has already been answered$/i, "error.plain.cardAnswered"],
  [/^couldn't load your repositories: no connection/i, "projects.repositoriesFailed.offline"],
  [/^couldn't load your repositories: github is signed out/i, "projects.repositoriesFailed.signedOut"],
  [/^couldn't load your repositories\.$/i, "projects.repositoriesFailed"],
  [/^(?:this question|the bot that asked this question) is no longer available$/i, "ask.unavailable"],
];

export function friendlyError(reason: unknown, fallback?: string): string {
  const whole = rawTextOf(reason).replace(IPC_PREFIX, "").trim();
  const text = STACKED.test(whole) ? whole.split("\n")[0]!.replace(/^Error: /, "").trim() : whole;
  const generic = () => fallback ?? t("error.plain.generic");
  if (!text) return generic();
  const refusal = SERVER_REFUSALS.find(([pattern]) => pattern.test(text));
  if (refusal) return t(refusal[1]);
  if (isStaleChunkError(text)) return t("error.plain.updated");
  if (reason instanceof Error && (reason.name === "AbortError" || reason.name === "TimeoutError") && !isPlainSentence(text)) return t("error.plain.timeout");
  const plain = plainErrorLine(text);
  if (plain !== undefined) return plain === t("error.plain.generic") || !isPlainSentence(plain) ? generic() : plain;
  return isPlainSentence(text) ? text : generic();
}

function isPlainSentence(text: string): boolean {
  return !RAW_FOR_PEOPLE.some((pattern) => pattern.test(text)) && !isTechnicalError(text);
}
