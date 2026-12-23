import { appMailOf } from "./app-mail.ts";
import type { AppCallTarget } from "./connected-apps.ts";
import { isOutboundTool, type ConnectorCall } from "./outbound.ts";
import { usedActionName } from "./own-apps.ts";
import { isPurchaseTool } from "./purchase.ts";

/** One action of a connected app, with what the list of apps says about it. */
export type AppCall = ConnectorCall & { app: AppCallTarget };

export const appSlug = (app: string, action: string): string => usedActionName({ app, action });

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const inputOf = (call: ConnectorCall): Record<string, unknown> => isRecord(call.arguments) ? call.arguments : {};

/** An effect the package marks as a change outranks a read word at the start of its name (find_or_create_contact). */
const withoutReadWords = (name: string): string =>
  name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/^(?:(?:get|list|fetch|search|read|find|retrieve|lookup|view|check|count|or)[^A-Za-z0-9]+)+/i, "");

const named = (call: AppCall, test: (name: string) => boolean): boolean =>
  [call.app.action, call.app.label].some((name) => test(withoutReadWords(name)));

export function changesApp(call: AppCall): boolean {
  if (call.app.raw) return !["GET", "HEAD"].includes(String(inputOf(call).method));
  return call.app.effect !== "read";
}

export function buysWithApp(call: AppCall): boolean {
  return !call.app.raw && changesApp(call) && named(call, isPurchaseTool);
}

function invitesPeople(call: AppCall): boolean {
  const { attendees } = inputOf(call);
  return Array.isArray(attendees) ? attendees.length > 0 : typeof attendees === "string" && attendees.trim() !== "";
}

/** Does this call reach a person, or move money? */
export function sendsWithApp(call: AppCall): boolean {
  if (!changesApp(call)) return false;
  if (appMailOf(call)) return true;
  return !call.app.raw && (buysWithApp(call) || invitesPeople(call) || named(call, isOutboundTool));
}
