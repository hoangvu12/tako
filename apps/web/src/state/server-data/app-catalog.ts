import { useEffect, useMemo } from "react";

import { capitalsLabel, nameApps } from "@/lib/app-tools";
import type { AppActionListing, AppEffect, AppListing } from "../../../../../packages/shared/connected-apps";
import type { DirectoryAnswer, DirectoryApp } from "../../../../../packages/shared/connector-directory";
import { EMAIL_SLUG } from "../../../../../packages/shared/email";
import { snapshotArrays } from "../api";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const CHANGES_ONLY_WITH_A_NEW_SERVER_VERSION = { afterMs: Infinity };

function listed<T>(answer: unknown): T[] {
  if (!Array.isArray(answer)) throw new Error("Invalid answer: not a list");
  return answer as T[];
}

const APPS: Read<AppListing[]> = {
  path: "/api/connectors/apps",
  due: CHANGES_ONLY_WITH_A_NEW_SERVER_VERSION,
  answer: (body) => {
    const apps = listed<AppListing>(body);
    nameApps(apps);
    return apps;
  },
  alwaysOfThisServer: true,
};
const MAKERS_OWN_SERVERS: Read<DirectoryApp[]> = {
  path: "/api/connectors/directory",
  due: CHANGES_ONLY_WITH_A_NEW_SERVER_VERSION,
  answer: (body) => snapshotArrays(body as DirectoryAnswer, "apps").apps.filter((app) => typeof app.url === "string"),
  alwaysOfThisServer: true,
};
const actionsOf = (app: string): Read<AppActionListing[]> => ({
  path: `${APPS.path}/${encodeURIComponent(app)}/actions`,
  due: CHANGES_ONLY_WITH_A_NEW_SERVER_VERSION,
  answer: listed<AppActionListing>,
  alwaysOfThisServer: true,
});

const mailboxEffect = (name: string): AppEffect => /_(DELETE|TRASH)/.test(name) ? "delete" : /_(SEARCH|READ|GET|LIST|FETCH|FIND)/.test(name) ? "read" : "write";
const MAILBOX_ACTIONS: Read<AppActionListing[]> = {
  path: "/api/connectors/tools",
  due: { on: ["mailboxes"] },
  answer: (body) => ((body as { services?: Record<string, { name: string; description?: string }[]> }).services?.[EMAIL_SLUG] ?? [])
    .map(({ name, description }) => ({ name, label: capitalsLabel(name) ?? name, about: description ?? "", effect: mailboxEffect(name) })),
};

function useAskedAgainOnOpening<Answer>(catalog: Shown<Answer>): Shown<Answer> {
  const { failed, askAgain } = catalog;
  useEffect(() => { if (failed) void askAgain(); }, []);
  return catalog;
}

export const useAppListings = (isWanted = true): Shown<AppListing[]> => useAskedAgainOnOpening(useRead(isWanted ? APPS : null));
export const useMakersOwnServers = (): Shown<DirectoryApp[]> => useAskedAgainOnOpening(useRead(MAKERS_OWN_SERVERS));
export const useAppActions = (app: string, isWanted = true): Shown<AppActionListing[]> => {
  const read = useMemo(() => app === EMAIL_SLUG ? MAILBOX_ACTIONS : actionsOf(app), [app]);
  return useRead(isWanted ? read : null);
};
