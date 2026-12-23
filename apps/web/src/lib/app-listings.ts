import { api } from "@/state/store";
import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import type { AppActionListing, AppEffect, AppListing } from "../../../../packages/shared/connected-apps";
import { EMAIL_SLUG } from "../../../../packages/shared/email";

let listings: AppListing[] | null = null;
let request: Promise<AppListing[]> | null = null;

/** The apps this build can connect. The list ships with the server, so one answer holds for the session. */
export function loadAppListings(): Promise<AppListing[]> {
  if (listings) return Promise.resolve(listings);
  request ??= api<AppListing[]>("/api/connectors/apps")
    .then((answer) => (listings = answer))
    .finally(() => { request = null; });
  return request;
}

export const appListingsNow = (): AppListing[] | null => listings;

export async function appListingsById(): Promise<ReadonlyMap<string, AppListing>> {
  return new Map((await loadAppListings()).map((listing) => [listing.id, listing]));
}

const actionRequests = new Map<string, Promise<AppActionListing[]>>();

/** What an app can do. The person's own mailbox is not in the app list; its tools come from the device that holds it. */
export function loadAppActions(app: string, deviceId = THIS_DEVICE): Promise<AppActionListing[]> {
  const key = app === EMAIL_SLUG ? `${app} ${deviceId}` : app;
  const asked = actionRequests.get(key);
  if (asked) return asked;
  const pending = (app === EMAIL_SLUG ? mailboxActions(deviceId) : api<AppActionListing[]>(`/api/connectors/apps/${encodeURIComponent(app)}/actions`))
    .catch((cause: unknown) => { actionRequests.delete(key); throw cause; });
  actionRequests.set(key, pending);
  return pending;
}

const mailboxEffect = (name: string): AppEffect => /_(DELETE|TRASH)/.test(name) ? "delete" : /_(SEARCH|READ|GET|LIST|FETCH|FIND)/.test(name) ? "read" : "write";

async function mailboxActions(deviceId: string): Promise<AppActionListing[]> {
  const answer = await apiOf(deviceId)<{ services?: Record<string, { name: string; description?: string }[]> }>("/api/connectors/tools");
  return (answer.services?.[EMAIL_SLUG] ?? []).map(({ name, description }) => ({ name, label: capitalsLabel(name) ?? name, about: description ?? "", effect: mailboxEffect(name) }));
}

/** "EMAIL_SEND_MESSAGE", as the own mailbox and the steps kept in older chats name an action, reads "Send message". */
export function capitalsLabel(name: string): string | undefined {
  const words = /^[A-Z][A-Z0-9]*_([A-Z0-9_]+)$/.exec(name)?.[1]?.replace(/_+/g, " ").trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : undefined;
}
