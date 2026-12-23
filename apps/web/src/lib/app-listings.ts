import { api } from "@/state/store";
import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import type { AppActionListing, AppEffect, AppListing } from "../../../../packages/shared/connected-apps";
import { EMAIL_SLUG } from "../../../../packages/shared/email";

let listings: AppListing[] | null = null;
let request: Promise<AppListing[]> | null = null;

function listed<T>(answer: T[]): T[] {
  if (!Array.isArray(answer)) throw new Error("Invalid answer: not a list");
  return answer;
}

export function loadAppListings(): Promise<AppListing[]> {
  if (listings) return Promise.resolve(listings);
  request ??= api<AppListing[]>("/api/connectors/apps")
    .then((answer) => (listings = listed(answer)))
    .finally(() => { request = null; });
  return request;
}

export const appListingsNow = (): AppListing[] | null => listings;

export async function appListingsById(): Promise<ReadonlyMap<string, AppListing>> {
  return new Map((await loadAppListings()).map((listing) => [listing.id, listing]));
}

const actionRequests = new Map<string, Promise<AppActionListing[]>>();

export function loadAppActions(app: string, deviceId = THIS_DEVICE): Promise<AppActionListing[]> {
  const key = app === EMAIL_SLUG ? `${app} ${deviceId}` : app;
  const asked = actionRequests.get(key);
  if (asked) return asked;
  const pending = (app === EMAIL_SLUG ? mailboxActions(deviceId) : api<AppActionListing[]>(`/api/connectors/apps/${encodeURIComponent(app)}/actions`).then(listed))
    .catch((cause: unknown) => { actionRequests.delete(key); throw cause; });
  actionRequests.set(key, pending);
  return pending;
}

const mailboxEffect = (name: string): AppEffect => /_(DELETE|TRASH)/.test(name) ? "delete" : /_(SEARCH|READ|GET|LIST|FETCH|FIND)/.test(name) ? "read" : "write";

async function mailboxActions(deviceId: string): Promise<AppActionListing[]> {
  const answer = await apiOf(deviceId)<{ services?: Record<string, { name: string; description?: string }[]> }>("/api/connectors/tools");
  return (answer.services?.[EMAIL_SLUG] ?? []).map(({ name, description }) => ({ name, label: capitalsLabel(name) ?? name, about: description ?? "", effect: mailboxEffect(name) }));
}

export function capitalsLabel(name: string): string | undefined {
  const words = /^[A-Z][A-Z0-9]*_([A-Z0-9_]+)$/.exec(name)?.[1]?.replace(/_+/g, " ").trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : undefined;
}
