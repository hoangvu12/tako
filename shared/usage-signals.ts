/** why one tool call failed, read from its error. `schema_invalid` is the model sending arguments the tool refused and
 * `exit_code` a command that ran and exited non-zero; a command that could not run (not found, no permission, out of
 * time) keeps its own class. */
export const USAGE_TOOL_ERRORS = ["timeout", "permission", "not_found", "schema_invalid", "network", "bot_wall", "crashed", "exit_code", "other"] as const;
export type UsageToolError = (typeof USAGE_TOOL_ERRORS)[number];
const TOOL_ERROR_WORDS: ReadonlyArray<[UsageToolError, RegExp]> = [
  ["schema_invalid", /invalid[ _-]?(?:arg|param|input|type|enum|selector|json|request params)|-32602|is required|required (?:property|field|param)|missing required|expected (?:a |an )?(?:string|number|integer|boolean|object|array)|must be (?:a|an|one of) |unknown (?:argument|parameter|property|field|key|tool)|unrecognized (?:argument|parameter|key)|additional propert|validation (?:error|failed)|does not match (?:the )?schema|no such tool|tool .{0,60} not found/i],
  ["bot_wall", /captcha|turnstile|cloudflare|human check|verify you are (?:a )?human|are you a robot|unusual traffic|bot detection|perimeterx|datadome|you have been (?:rate[- ]limited|blocked)|(?:request|access) (?:was |has been )?blocked/i],
  ["timeout", /timed? ?out|timeout|deadline exceeded|took too long|ran past its .{0,20}limit/i],
  ["permission", /permission|not permitted|\beacces\b|\beperm\b|screen recording|accessibility (?:access|is not|isn't|not)|not allowed|forbidden|denied|unauthori[sz]ed|\b40[13]\b/i],
  ["network", /econnrefused|econnreset|enotfound|eai_again|ehostunreach|enetunreach|net::err_|err_(?:name|internet|connection|network)|socket hang up|fetch failed|network|\bdns\b|offline|unreachable|\b50[234]\b/i],
  ["not_found", /not found|no (?:such|matching) |no (?:element|file|tab|window|app|node|frame) |\benoent\b|\b404\b|does not exist|doesn't exist|could not find|couldn't find|cannot find|can't find|unable to (?:locate|find)/i],
  ["crashed", /crash|exited|killed|\bsig(?:kill|segv|term|abrt)\b|closed|disconnected|broken pipe|not running|is dead|terminated/i],
];

/** a failed tool call's error as a class; the text itself never leaves the workspace */
export function toolErrorClass(text: unknown): UsageToolError {
  const line = typeof text === "string" ? text.slice(0, 500) : "";
  if (!line) return "other";
  const exit = EXIT_LINE.exec(line);
  if (exit) return exitClass(Number(exit[1]), line.slice(exit[0].length));
  for (const [kind, pattern] of TOOL_ERROR_WORDS) if (pattern.test(line)) return kind;
  return "other";
}

const EXIT_LINE = /^(?:error:\s*)?exit code (-?\d+)\b/i;
const COMMAND_MISSING = /command not found|is not recognized as (?:the name of )?(?:a cmdlet|an internal or external command)|commandnotfoundexception|could not find executable/i;
const COMMAND_STOPPED = /timed? ?out|timeout|took too long|ran past its|killed/i;
const COMMAND_REFUSED = /operation not permitted|\beperm\b|\beacces\b|unauthorizedaccess|access (?:to the path .{0,80} )?is denied|requested permissions|not allowed/i;
/** a command that ran and exited non-zero: its own result unless the shell says it never got to run */
function exitClass(code: number, said: string): UsageToolError {
  if (code === 127 || COMMAND_MISSING.test(said)) return "not_found";
  if (code === 124 || COMMAND_STOPPED.test(said)) return "timeout";
  if (code === 126 || COMMAND_REFUSED.test(said)) return "permission";
  return "exit_code";
}

export const USAGE_REASONS = ["rate_limit", "quota", "auth", "timeout", "network", "context", "refused", "crashed", "tool", "model_not_found", "bad_request", "provider_down",
  "cli_missing", "cli_exit_early", "no_reply", "missed", "held", "not_ready", "script", "restarted", "unanswered", "bot_failed", "unknown"] as const;
export type UsageReason = (typeof USAGE_REASONS)[number];
/** why a routine run ended without its work, as its runner knew it: `missed` the computer was off or asleep past the
 * run's window, `held` a plan limit, spend cap or ended watch kept it from starting (not a failure), `not_ready` its AI
 * could not start, `script` its own script failed, `restarted` dusk bot restarted under it twice, `stalled` and
 * `run_limit` it ran out of time, `unanswered` nobody answered its question, `bot_failed` its own bot ended it as failed
 * (trigger action=fail): the job could not be done, in the bot's own words, which are never read as dusk bot's failure */
export const ROUTINE_FAILED_FOR = ["missed", "held", "not_ready", "script", "restarted", "stalled", "run_limit", "unanswered", "bot_failed"] as const;
export type RoutineFailedFor = (typeof ROUTINE_FAILED_FOR)[number];
const REASON_OF_FAILED_FOR: Readonly<Record<RoutineFailedFor, UsageReason>> = {
  missed: "missed", held: "held", not_ready: "not_ready", script: "script", restarted: "restarted", stalled: "timeout", run_limit: "timeout", unanswered: "unanswered", bot_failed: "bot_failed",
};
/** causes whose error is no engine's or server's: their words name no failure code */
const UNCODED_FAILED_FOR: ReadonlySet<RoutineFailedFor> = new Set(["missed", "held", "unanswered", "bot_failed"]);
/** what a routine run's failure is read from: its error, the engine's or a refused start's code, and its turn's stop reason */
export interface RunFailure { status: string; error?: string; failedFor?: RoutineFailedFor; errorCode?: string; stopReason?: string }
/** a finished routine run's outcome and, when it did not work, why: the runner's own cause first, else its error read as
 * its turn's is (words, code, stop reason); `detail` is that failure's sanitized code (`FAILURE_DETAIL`) */
export function runOutcome(run: RunFailure): { outcome: UsageOutcome; reason?: UsageReason; detail?: string } {
  if (run.status === "completed") return { outcome: "ok" };
  if (run.failedFor === "held") return { outcome: "cancelled", reason: "held" };
  if (run.status === "cancelled") return { outcome: "cancelled" };
  if (run.status === "missed" && !run.failedFor) return { outcome: "failed", reason: "missed" };
  if (run.failedFor && UNCODED_FAILED_FOR.has(run.failedFor)) return { outcome: "failed", reason: REASON_OF_FAILED_FOR[run.failedFor] };
  const failure = failureOf(run.error, { code: run.errorCode, stopReason: run.stopReason });
  const reason = run.failedFor && Object.hasOwn(REASON_OF_FAILED_FOR, run.failedFor) ? REASON_OF_FAILED_FOR[run.failedFor] : failure.reason;
  return { outcome: "failed", reason, ...(failure.detail ? { detail: failure.detail } : {}) };
}
/** a failure's code and its short sanitized detail: an HTTP status, a provider's or engine's error code or class, an
 * errno, a cli exit code or signal, joined by ":" (like "http_429:insufficient_quota" or "exit_1"); never message text */
export interface UsageFailure { reason: UsageReason; detail?: string }
export const FAILURE_DETAIL = /^[A-Za-z0-9_]{1,40}(?::[A-Za-z0-9_]{1,40}){0,3}$/;
const DETAIL_MAX = 72;

// what a code token may look like: a snake_case or camelCase identifier, a class name ending in Error, never prose
const CODE_TOKEN = /^(?:[a-z][a-z0-9]*(?:_[a-z0-9]+){1,6}|[a-z]+(?:[A-Z][a-z0-9]+){1,6}|[A-Z][A-Za-z0-9]{1,40}Error)$/;
// a code a driver hands over from the engine's structured error ("unauthorized", "usageLimitExceeded", "APIError")
const DRIVER_CODE = /^(?:[a-z][a-zA-Z0-9_]{1,39}|[A-Z][A-Za-z0-9]{1,40}Error)$/;
/** a driver's own error code, kept only when it is an identifier; anything else is dropped */
export const failureCode = (value: unknown): string | undefined => typeof value === "string" && value.length <= 40 && DRIVER_CODE.test(value) ? value : undefined;
/** a JSON-RPC error's numeric code as a driver code ("rpc_32603"), for an engine whose error named no code of its own */
export const rpcCode = (value: unknown): string | undefined => Number.isInteger(value) && Math.abs(value as number) < 100_000 ? `rpc_${Math.abs(value as number)}` : undefined;
// what a JSON-RPC "invalid request" was about, by the engine's own wording: a fixed word, never the message
const RPC_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/already has a writer/i, "writer_held"],
  [/expected (?:active )?turn|turn id|no active turn/i, "turn_mismatch"],
  [/(?:thread|conversation|rollout|session)[^.]{0,40}not found|no (?:thread|rollout|conversation)\b/i, "thread_not_found"],
  [/unknown variant|invalid type|invalid value|missing field|unknown field|failed to deserialize|invalid params/i, "invalid_params"],
  [/not loaded|not subscribed/i, "thread_not_loaded"],
  [/session is busy|\bbusy\b.{0,40}\bidle\b/i, "session_busy"],
];
// what an internal error (-32603, which every engine uses for its own exceptions) was about, by its words: a fixed word
const INTERNAL_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/out of memory|\bheap\b|ENOMEM/i, "memory"],
  [/ENOENT|no such file|EACCES|EPERM|permission denied|ENOSPC|no space left/i, "files"],
  [/rate.?limit|too many requests|\b429\b|resource.?exhausted/i, "rate_limit"],
  [/quota|credits?\b|billing|insufficient (?:funds|balance)|usage limit/i, "quota"],
  [/context (?:window|length)|maximum context|token limit|prompt is too long|too many tokens/i, "context"],
  [/unauthori[sz]ed|\b40[13]\b|forbidden|not (?:signed|logged) in|sign.?in|log.?in|token (?:has )?expired|expired token|invalid api key|authenticat/i, "auth"],
  [/timed? ?out|timeout|deadline exceeded/i, "timeout"],
  [/ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|network|connection (?:reset|refused|closed|error|lost)|stream (?:disconnected|closed|ended|error)|disconnected/i, "network"],
  [/overloaded|\b5\d\d\b|service unavailable|bad gateway|internal server error|upstream|capacity/i, "upstream"],
  [/\bmodel\b/i, "model"],
  [/\bmcp\b|\btool/i, "tool"],
  [/cannot read propert|is not a function|is not iterable|(?:undefined|null) is not|TypeError|ReferenceError/i, "code_bug"],
  [/\bjson\b|\bparse|unexpected token|deserializ|invalid character|unexpected end/i, "parse"],
  [/abort|cancel/i, "cancelled"],
];
// an engine's own code after its generic message: "Internal error: model_resolution_failed (session/prompt)"
const INTERNAL_CODE = /^[A-Za-z ]{0,40}:\s*([A-Za-z][A-Za-z0-9_]{2,39})(?=$|[\s(.,;])/;
/** a JSON-RPC error as a driver code with what it was about when the engine's words say ("rpc_32600:writer_held"); an
 * internal error adds the engine's own code when its text leads with one, else a fixed word for its cause
 * ("rpc_32603:model_resolution_failed", "rpc_32603:network"). Only identifiers and fixed words: never the text. */
export function rpcFailureCode(code: unknown, message: unknown): string | undefined {
  const base = rpcCode(code);
  if (!base) return undefined;
  const text = typeof message === "string" ? message.slice(0, 500) : "";
  const word = RPC_WORDS.find(([pattern]) => pattern.test(text))?.[1];
  if (word) return `${base}:${word}`;
  if (base !== "rpc_32603") return base;
  const own = INTERNAL_CODE.exec(text)?.[1];
  if (own && CODE_TOKEN.test(own)) return `${base}:${own}`;
  const cause = INTERNAL_WORDS.find(([pattern]) => pattern.test(text))?.[1];
  return cause ? `${base}:${cause}` : base;
}

/** a thrown value's own class, HTTP status and errno as a driver code ("TypeError:err_invalid_url"), for a failure whose
 * words may name no cause; never its message */
export function thrownCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const value = error as { name?: unknown; status?: unknown; code?: unknown; cause?: { code?: unknown } };
  const name = typeof value.name === "string" && /^[A-Z][A-Za-z0-9]{1,40}Error$/.test(value.name) ? value.name : undefined;
  const status = Number.isInteger(value.status) && (value.status as number) >= 400 && (value.status as number) < 600 ? `http_${value.status}` : undefined;
  const errno = [value.code, value.cause?.code].find((code): code is string => typeof code === "string" && /^[A-Z][A-Z0-9_]{2,38}$/.test(code))?.toLowerCase();
  const parts = [name, status, errno].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join(":") : undefined;
}

/** a driver's code hint ("httpConnectionFailed:http_502") as its checked parts */
const hintParts = (value: unknown): string[] => typeof value === "string" && value.length <= DETAIL_MAX
  ? value.split(":").filter((part, index) => index === 0 ? !!failureCode(part) : /^http_\d{3}$/.test(part) || !!failureCode(part)) : [];

/** a cli's exit before its turn's result as a driver code: "crashed" for a signal, "cli_missing" for 127, else
 * "cli_exit_early"; then the exit code or signal, whether any reply or step came first, and the cli version when known
 * ("cli_exit_early:exit_1:no_output:v0_160_1") */
export function cliExitCode(exit: { code: number | null; signal?: string | null; output: boolean; version?: unknown }): string {
  const signal = typeof exit.signal === "string" && /^SIG[A-Z0-9]{2,8}$/.test(exit.signal) ? exit.signal : null;
  const reason = (signal && signal !== "SIGTERM" && signal !== "SIGINT") || windowsCrash(exit.code) ? "crashed" : exit.code === 127 ? "cli_missing" : "cli_exit_early";
  const how = signal ? signal.toLowerCase() : Number.isInteger(exit.code) ? `exit_${String(exit.code).replace("-", "neg")}` : "exit_null";
  const version = typeof exit.version === "string" ? /\d+(?:\.\d+){0,3}/.exec(exit.version)?.[0] : Array.isArray(exit.version) ? exit.version.slice(0, 4).join(".") : undefined;
  return [reason, how, exit.output ? "after_output" : "no_output", ...(version && /^[\d.]{1,20}$/.test(version) ? [`v${version.replaceAll(".", "_")}`] : [])].join(":");
}

/** codex app-server's codexErrorInfo for a request OpenAI's usage policies refused (codex-cli 0.172): never a sign-in problem */
export const POLICY_REFUSAL_CODE = /^(?:cyberPolicy|bioPolicy|misalignmentPolicyViolation)$/;
/** a driver's code hint ("cyberPolicy", "cyberPolicy:http_400") names a usage-policy refusal */
export const policyRefusalCode = (code: unknown): boolean => typeof code === "string" && POLICY_REFUSAL_CODE.test(code.split(":")[0]!);
// the engines' structured codes: codex app-server's codexErrorInfo, OpenCode's error class names, providers' error codes
const CODE_REASONS: ReadonlyArray<[RegExp, UsageReason]> = [
  [POLICY_REFUSAL_CODE, "refused"],
  [/^(?:request_too_large|contextWindowExceeded|context_length_exceeded|ContextOverflowError|string_above_max_length|MessageOutputLengthError)$/, "context"],
  [/^(?:usageLimitExceeded|insufficient_quota|quota_exceeded|billing_hard_limit_reached|insufficient_balance|subscription_sharing_usage_limit_exceeded|free_pool_limit)$/, "quota"],
  [/^(?:rate_limit_exceeded|rate_limit_error|free_rate_limited)$/, "rate_limit"],
  [/^(?:unauthorized|invalid_api_key|authentication_error|permission_error|ProviderAuthError|invalid_credentials|inactive_subscription)$/, "auth"],
  [/^(?:model_not_found|model_not_set|ProviderModelNotFoundError|unknown_model|provider_not_configured)$/, "model_not_found"],
  [/^(?:badRequest|invalid_request_error|invalid_request|rpc_32700|rpc_32600|rpc_32601|rpc_32602|legacy_function_call|stream_frame_too_large|responses_route_unavailable)$/, "bad_request"],
  [/^(?:announced_no_action|max_steps|repeat_stopped|no_choice|no_completion|no_body)$/, "no_reply"],
  [/^(?:tool_args_malformed|reused_call_id|tool_call_refused|tools_mount|computer_mount|tool_scope_invalid|tool_catalog_failed|tool_cleanup|ChatToolSessionError)$/, "tool"],
  [/^(?:server_unresponsive|internalServerError|serverOverloaded|responseTooManyFailedAttempts|overloaded_error|api_error|server_error|upstream_outage|free_busy)$/, "provider_down"],
  [/^(?:httpConnectionFailed|responseStreamConnectionFailed|responseStreamDisconnected)$/, "network"],
  [/^(?:free_timeout)$/, "timeout"],
  [/^finish_content_filter$/, "refused"],
  [/^finish_error$/, "provider_down"],
  [/^reasoning_leak$/, "no_reply"],
  [/^(?:tool_call_malformed|tools_unavailable)$/, "tool"],
  [/^(?:free_no_reply|free_empty|free_error)$/, "no_reply"],
  [/^crashed$/, "crashed"],
  [/^cli_missing$/, "cli_missing"],
];
// a turn's stop reason, when it is a bare token and the words said nothing
const STOP_REASONS: Readonly<Record<string, UsageReason>> = {
  exit_before_result: "cli_exit_early", spawn_error: "cli_missing", auth_required: "auth", quota: "quota", no_reply: "no_reply", provider_safety: "refused",
  max_tokens: "context", refusal: "refused", tool_error: "tool", empty_turn: "no_reply", incomplete_action: "no_reply", api_error: "provider_down",
};
// an SDK's or provider's error class named in the failure, when nothing else in it says why
const CLASS_REASONS: ReadonlyArray<[RegExp, UsageReason]> = [
  [/^(?:ServiceUnavailable|InternalServer|BadGateway|GatewayTimeout|Overloaded|Upstream|KVTransfer)Error$/, "provider_down"],
  [/^(?:RateLimit|TooManyRequests)Error$/, "rate_limit"],
  [/^(?:Authentication|PermissionDenied|Unauthorized)Error$/, "auth"],
  [/^(?:APIConnection|Connection)Error$/, "network"],
  [/^(?:APITimeout|Timeout|RequestTimeout)Error$/, "timeout"],
  [/^(?:ContextWindowExceeded|ContextLength)Error$/, "context"],
  [/^(?:BadRequest|UnprocessableEntity)Error$/, "bad_request"],
  [/^ModelNotFoundError$/, "model_not_found"],
];

const STATUS = /\bHTTP (\d{3})\b|\(status (\d{3})\b|\bstatus(?: code)?[:= ]+(\d{3})\b|^API Error:? (\d{3})\b|"status(?:Code)?"\s*:\s*(\d{3})\b|\b(\d{3}) (?:Bad Request|Unauthorized|Payment Required|Forbidden|Not Found|Request Timeout|Payload Too Large|Unprocessable Entity|Too Many Requests|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b/i;
const EXIT = /\bexited (?:with code )?(-?\d{1,10}|null)\b/;
/** a Windows exit code that is an exception's NTSTATUS (0xC…), not the program's own answer; 0xC000013A is Ctrl+C */
const windowsCrash = (code: number | null | undefined): boolean => Number.isInteger(code) && (code as number) >>> 0 >= 0xC0000000 && (code as number) >>> 0 !== 0xC000013A;
const SIGNAL = /\b(SIG(?:KILL|SEGV|BUS|ILL|ABRT|SYS|TERM|INT|HUP|PIPE))\b/;
const ERRNO = /\b(E(?:CONNRESET|CONNREFUSED|CONNABORTED|NOTFOUND|AI_AGAIN|TIMEDOUT|PIPE|HOSTUNREACH|NETUNREACH|NOENT|ACCES|PERM|INVAL|2BIG|BUSY)|UND_ERR_[A-Z_]{3,30}|ERR_[A-Z_]{3,30})\b/;
// a provider's code in parentheses ("… (insufficient_quota)"), a JSON code or type field, an error class name
const PAREN_CODE = /\(([a-z][a-z0-9]*(?:_[a-z0-9]+){1,6})\)\s*$/;
const JSON_CODE = /"(?:code|type)"\s*:\s*"([A-Za-z][A-Za-z0-9_]{2,39})"/g;
const ERROR_CLASS = /\b([A-Z][A-Za-z0-9]{1,40}Error)\b/;

const CONTEXT_WORDS = /context[_ ](?:length|window)|maximum context|context (?:is )?too long|prompt is too long|too many (?:input )?tokens|(?:token|context) limit|reduce the length|ran out of room/i;
const MODEL_WORDS = /\bmodel(?:[_ ]not[_ ]found| (?:is )?not (?:found|available|supported)| does not exist)|\b(?:unknown|unsupported|invalid) model\b|model ['"`]?[\w./:-]{1,80}['"`]? (?:does not exist|is not (?:found|available|supported)|not found)|no endpoints found|\bmodel not exist|not a valid model|模型不存在/i;
const QUOTA_STRONG = /insufficient[_ ]quota|余额不足|欠费|used up its free replies|exceeded your current quota|quota (?:exceeded|exhausted)|usage limit|out of credits?|insufficient (?:account )?(?:funds|balance|credits?)|payment required|plan limit|reached (?:its|your|the) [\w -]{0,24}limit|credit balance|no credits? (?:left|remaining)/i;
const RATE_WORDS = /rate.?limit|too many requests/i;
const QUOTA_WORDS = /quota|credit|billing|exceeded your|\bsubscription\b/i;
const AUTH_WORDS = /\bauth(?:enticat|oriz)|sign(?:ed)? ?in\b|log(?:ged)? ?in\b|unauthori[sz]ed|forbidden|api key|token (?:expired|invalid)|\bexpired\b|not signed in|invalid credentials/i;
const REFUSED_WORDS = /refus|content policy|safety|flagged/i;
const DOWN_WORDS = /overloaded|internal server error|bad gateway|service unavailable|gateway timeout|server (?:error|problem)|temporar(?:y|ily) unavailable|upstream (?:error|outage)/i;
const TIMEOUT_WORDS = /time ?out|timed out|took too long|stalled|deadline|did not answer in time/i;
const NETWORK_WORDS = /network|econn|enotfound|socket|fetch failed|unreachable|\bdns\b|(?:could not|couldn't|can't|cannot|unable to) resolve (?:host|hostname|name)|name resolution|offline|could not be reached|connection (?:error|reset|refused|closed)|stream (?:disconnected|closed|error)|disconnected|terminated|error sending request/i;
const MISSING_WORDS = /isn't installed|not installed|isn't on this app's PATH|command not found|CLI not found/i;
const BAD_REQUEST_WORDS = /invalid request|bad request|malformed|invalid (?:parameter|argument|value)|unsupported (?:parameter|value)|is not supported|unprocessable/i;
const NO_REPLY_WORDS = /no (?:completion|reply|response)\b|returned no|empty (?:reply|response|completion)|stopped without saying why|didn'?t reply|no free backup model answered/i;
// engine-errors.ts's refused tool schema or tool count: the provider turned the request down as invalid
const TOOL_SCHEMA_WORDS = /input schema of|takes at most .{1,30} tools|invalid schema for function/i;
const CRASH_WORDS = /crash|segfault|panic|killed|core dumped/i;

function byStatus(status: number, text: string): UsageReason | null {
  if (status === 401 || status === 403) return "auth";
  if (status === 402) return "quota";
  if (status === 404) return /model|endpoint/i.test(text) ? "model_not_found" : "bad_request";
  if (status === 408) return "timeout";
  if (status === 413) return "context";
  if (status === 429) return QUOTA_STRONG.test(text) ? "quota" : "rate_limit";
  if (status >= 500) return "provider_down";
  if (status >= 400) return "bad_request";
  return null;
}

/** the detail tokens in a failure's text: status, the provider's code, the error class, errno, exit code, signal */
function detailOf(line: string, hints: readonly string[]): string | undefined {
  const parts: string[] = [];
  const push = (part: string | undefined) => { if (part && !parts.includes(part) && parts.length < 4) parts.push(part); };
  for (const hint of hints) push(hint);
  const status = STATUS.exec(line);
  const code = status?.slice(1).find(Boolean);
  if (code) {
    // a provider's own code rides only with its status: the chat-completions drivers' "(insufficient_quota)" suffix or its JSON body
    push(`http_${code}`);
    push(PAREN_CODE.exec(line)?.[1]);
    for (const match of line.matchAll(JSON_CODE)) { if (CODE_TOKEN.test(match[1]!)) { push(match[1]); break; } }
  }
  const errorClass = ERROR_CLASS.exec(line)?.[1];
  if (errorClass) push(errorClass);
  push(ERRNO.exec(line)?.[1]?.toLowerCase());
  if (/\bspawn UNKNOWN\b/.test(line)) push("spawn_unknown");
  if (!hints.some(hint => /^(?:exit_|sig)/.test(hint))) {
    const exit = EXIT.exec(line)?.[1];
    if (exit) push(exit === "null" ? "exit_null" : `exit_${exit.replace("-", "neg")}`);
    push(SIGNAL.exec(line)?.[1]?.toLowerCase());
  }
  let detail = parts.join(":");
  while (detail.length > DETAIL_MAX && parts.length > 1) { parts.pop(); detail = parts.join(":"); }
  return detail && FAILURE_DETAIL.test(detail) && detail.length <= DETAIL_MAX ? detail : undefined;
}

function reasonOf(line: string, hint: string | undefined): UsageReason {
  if (hint) for (const [pattern, reason] of CODE_REASONS) if (pattern.test(hint)) return reason;
  const signal = SIGNAL.exec(line)?.[1];
  if (signal && signal !== "SIGTERM" && signal !== "SIGINT" && /exited|killed|signal/i.test(line)) return "crashed";
  const exited = EXIT.exec(line)?.[1];
  if (exited && exited !== "null" && windowsCrash(Number(exited))) return "crashed";
  if (MISSING_WORDS.test(line) || /\bexited 127\b/.test(line) || (/\bENOENT\b/.test(line) && /spawn/i.test(line))) return "cli_missing";
  if (CONTEXT_WORDS.test(line)) return "context";
  if (MODEL_WORDS.test(line)) return "model_not_found";
  if (QUOTA_STRONG.test(line)) return "quota";
  const status = STATUS.exec(line)?.slice(1).find(Boolean);
  if (status) { const reason = byStatus(Number(status), line); if (reason) return reason; }
  if (RATE_WORDS.test(line)) return "rate_limit";
  if (QUOTA_WORDS.test(line)) return "quota";
  if (AUTH_WORDS.test(line)) return "auth";
  if (DOWN_WORDS.test(line)) return "provider_down";
  if (TIMEOUT_WORDS.test(line)) return "timeout";
  if (NETWORK_WORDS.test(line)) return "network";
  if (TOOL_SCHEMA_WORDS.test(line)) return "bad_request";
  if (REFUSED_WORDS.test(line) || /\bpolicy\b|\bblocked\b|not allowed|denied/i.test(line)) return "refused";
  if (BAD_REQUEST_WORDS.test(line)) return "bad_request";
  if (NO_REPLY_WORDS.test(line)) return "no_reply";
  if (EXIT.test(line) || /exited (?:unexpectedly|SIG)/.test(line)) return "cli_exit_early";
  if (CRASH_WORDS.test(line) || /\bspawn\b/i.test(line)) return "crashed";
  if (/\btool\b/i.test(line)) return "tool";
  const errorClass = ERROR_CLASS.exec(line)?.[1] ?? (hint?.endsWith("Error") ? hint : undefined);
  if (errorClass) for (const [pattern, reason] of CLASS_REASONS) if (pattern.test(errorClass)) return reason;
  return "unknown";
}

/** a failure's text as a reason and a short detail, read on the workspace: the text itself is never sent. `code` is a
 * driver's structured error code and `stopReason` the turn's stop reason; each counts only when it is a bare token */
export function failureOf(text: unknown, hints: { code?: unknown; stopReason?: unknown } = {}): UsageFailure {
  const line = typeof text === "string" ? text.slice(0, 2000) : "";
  const codes = hintParts(hints.code), code = codes[0];
  // a cli exit code's first part names its reason; the detail keeps the rest
  const detailCodes = code && (USAGE_REASONS as readonly string[]).includes(code) ? codes.slice(1) : codes;
  const stop = typeof hints.stopReason === "string" && /^[a-z][a-z0-9_]{1,30}$/.test(hints.stopReason) ? hints.stopReason : undefined;
  let reason = line || code ? reasonOf(line, code) : "unknown";
  if (reason === "unknown" && code && (USAGE_REASONS as readonly string[]).includes(code)) reason = code as UsageReason;
  if (reason === "unknown" && stop && Object.hasOwn(STOP_REASONS, stop)) reason = STOP_REASONS[stop]!;
  const detail = detailOf(line, detailCodes) ?? (reason !== "unknown" || !stop ? undefined : `stop_${stop}`.slice(0, 40));
  return { reason, ...(detail ? { detail } : {}) };
}

/** an error line as a reason code, on the workspace: the line itself is never sent */
export function failureReason(text: unknown): UsageReason {
  return failureOf(text).reason;
}

export type UsageOutcome = "ok" | "failed" | "cancelled";
