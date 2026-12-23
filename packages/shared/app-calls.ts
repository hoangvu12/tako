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

const REACHES_PEOPLE = /(?:^|_)(?:resend|notify)(?:_|$)|(?:^|_)(?:create|add|new|make|start|launch|schedule)_(?:\w+_)?(?:sms|campaigns?|newsletters?|announcements?|status_update|(?:phone|outbound|agent)_calls?|calls?$|call_agent)(?:_|$)|(?:^|_)make_(?:\w+_)?call(?:_|$)/;
/** Sends whose own words don't say so. */
const ALSO_SENDS: ReadonlySet<string> = new Set([
  "mastodon/create_status", "mastodon/schedule_status", "typefully/typefully_schedule_draft", "kapso/request_user_location", "pinterest/createPinFromMedia", "discord/discord_create_thread", "heartbeat/heartbeat_create_thread", "github/create_pull_request_review", "github/add_collaborator",
  "asana/add_user_to_workspace",
]);

function reachesPeople(name: string): boolean {
  const words = name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  return REACHES_PEOPLE.test(words) && !/(?:^|_)drafts?(?:_|$)/.test(words);
}

function invitesPeople(call: AppCall): boolean {
  const { attendees } = inputOf(call);
  return Array.isArray(attendees) ? attendees.length > 0 : typeof attendees === "string" && attendees.trim() !== "";
}

/** Does this call reach a person, or move money? */
export function sendsWithApp(call: AppCall): boolean {
  if (!changesApp(call)) return false;
  if (appMailOf(call)) return true;
  return !call.app.raw && (buysWithApp(call) || invitesPeople(call) || named(call, isOutboundTool) || named(call, reachesPeople) || ALSO_SENDS.has(call.slug));
}
