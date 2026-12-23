import type { SendResult } from "../../packages/shared/outbound.ts";
import { contentValues, rpcResult } from "./gmail-draft-read.ts";
import { recordsBody } from "./records-block.ts";

const saysFailed = (value: unknown, depth = 0): boolean => {
  if (!value || typeof value !== "object" || depth > 8) return false;
  return (value as { successful?: unknown }).successful === false || Object.values(value).some((child) => saysFailed(child, depth + 1));
};

const CLIENT_ERROR_EXCEPT_TIMEOUT = /(?:status|code|error|http)\W{0,6}(?:code\W{0,6})?4(?!08)\d\d\b/iu;

export function relaySendResult(answer: { status: number; bytes: Uint8Array }): SendResult {
  if (answer.status >= 400) return { state: answer.status < 500 && answer.status !== 408 ? "failed" : "unknown" };
  const result = rpcResult(new TextDecoder().decode(answer.bytes));
  if (!result) return { state: "unknown" };
  const values = contentValues(result, recordsBody);
  if ((result as { isError?: unknown }).isError !== true && !values.some((value) => saysFailed(value))) return { state: "sent" };
  return { state: CLIENT_ERROR_EXCEPT_TIMEOUT.test(JSON.stringify(values)) ? "failed" : "unknown" };
}
