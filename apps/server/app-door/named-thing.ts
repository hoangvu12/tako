import type { AppCall } from "../../../packages/shared/app-calls.ts";
import type { AppListing } from "../../../packages/shared/connected-apps.ts";
import type { AppShare } from "../../../packages/shared/wire.ts";
import { isRecord } from "../../../packages/shared/json.ts";
import { appActionCard, toolCallFacts } from "../mcp-tool-hints.ts";
import type { AppRead } from "./door.ts";

interface NameLookup {
  field: string;
  read: string;
  readField: string;
  name: "name" | "title";
}

const LOOKUPS: Readonly<Record<string, readonly NameLookup[]>> = {
  googledrive: [
    { field: "file_id", read: "drive_get_file", readField: "file_id", name: "name" },
    { field: "document_id", read: "drive_get_file", readField: "file_id", name: "name" },
    { field: "drive_id", read: "drive_get_shared_drive", readField: "drive_id", name: "name" },
  ],
  googledocs: [{ field: "documentId", read: "get_document", readField: "documentId", name: "title" }],
  googlesheets: [{ field: "spreadsheet_id", read: "sheets_get_spreadsheet", readField: "spreadsheet_id", name: "title" }],
  googleslides: [{ field: "presentation_id", read: "get_presentation", readField: "presentation_id", name: "title" }],
  asana: [
    { field: "task", read: "get_task", readField: "task", name: "name" },
    { field: "project", read: "get_project", readField: "project", name: "name" },
  ],
  linear: [
    { field: "issue_id", read: "linear_issue_get", readField: "issue_id", name: "title" },
    { field: "project_id", read: "linear_project_get", readField: "project_id", name: "name" },
  ],
};

const SHARES: Readonly<Record<string, Readonly<Record<string, "anyone" | { with: string }>>>> = {
  googledrive: { drive_set_public_access: "anyone", drive_share_file: { with: "user_email" } },
};

export const NAME_LOOKUP_MS = 3_000;
const NAME_CHARS = 200;

export type ReadsApp = (read: AppRead) => Promise<unknown>;
export interface NamedThing { name?: string; share?: AppShare }

const inputOf = (call: AppCall): Record<string, unknown> => isRecord(call.arguments) ? call.arguments : {};

function lookupOf(call: AppCall): { lookup: NameLookup; id: string } | undefined {
  if (call.app.raw) return undefined;
  const input = inputOf(call);
  for (const lookup of LOOKUPS[call.app.id] ?? []) {
    const id = input[lookup.field];
    if (typeof id === "string" && id.trim()) return { lookup, id: id.trim() };
  }
  return undefined;
}

function shareOf(call: AppCall): AppShare | undefined {
  const share = call.app.raw ? undefined : SHARES[call.app.id]?.[call.app.action];
  if (!share) return undefined;
  if (share === "anyone") return { anyoneWithLink: true };
  const who = inputOf(call)[share.with];
  return typeof who === "string" && who.trim() ? { withPerson: who.trim().slice(0, NAME_CHARS) } : undefined;
}

async function nameOf(botId: string, call: AppCall, read: ReadsApp): Promise<string | undefined> {
  const found = lookupOf(call);
  if (!found || !call.app.account) return found?.id;
  const { lookup, id } = found;
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<undefined>((resolve) => { timer = setTimeout(() => { stop.abort(); resolve(undefined); }, NAME_LOOKUP_MS); });
  try {
    const output = await Promise.race([read({ botId, app: call.app.id, account: call.app.account, action: lookup.read, input: { [lookup.readField]: id }, signal: stop.signal }), tooLate]);
    const name = isRecord(output) ? output[lookup.name] : undefined;
    return typeof name === "string" && name.trim() ? name.trim().slice(0, NAME_CHARS) : id;
  } catch {
    return id;
  } finally {
    clearTimeout(timer);
  }
}

export async function thingNamed(botId: string, call: AppCall, read: ReadsApp): Promise<NamedThing> {
  const name = await nameOf(botId, call, read), share = shareOf(call);
  return { ...(name ? { name } : {}), ...(share ? { share } : {}) };
}

export function appAction(call: AppCall, app: AppListing, { name, share }: NamedThing) {
  const input = inputOf(call);
  const shown = { id: app.id, label: app.label, domain: app.website && URL.canParse(app.website) ? new URL(app.website).hostname : null };
  if (call.app.raw) return appActionCard("api_request", shown, undefined, toolCallFacts({ method: input.method, path: input.path }));
  const facts = toolCallFacts(input);
  return { ...appActionCard(call.app.action, shown, { title: call.app.label, readOnly: call.app.effect === "read", destructive: call.app.effect === "delete" }, name ? { ...facts, target: name } : facts), ...(share ? { share } : {}) };
}
