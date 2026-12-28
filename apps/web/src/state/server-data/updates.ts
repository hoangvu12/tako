import { skipToken, useQuery } from "@tanstack/react-query";

import { THIS_DEVICE } from "@/lib/device-facts";
import { LATEST_URL, parseChangelog, parseLatestFeed, type LatestFeed, type Release } from "../../../../../packages/shared/release-notes";
import type { UpdateCheck } from "../../../../../packages/shared/server-update";
import { sendTo } from "./changes";
import { useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const ASK_AGAIN_AFTER_MS = 60 * 60_000;

const UPDATE_CHECK: Read<UpdateCheck> = {
  path: "/api/updates/check",
  due: { afterMs: ASK_AGAIN_AFTER_MS },
  answer: (body) => body as UpdateCheck,
  alwaysOfThisServer: true,
};

const SERVER_DESCRIPTION: Read<unknown> = {
  path: "/.well-known/tako/environment",
  due: { afterMs: ASK_AGAIN_AFTER_MS },
  answer: (body) => body,
  alwaysOfThisServer: true,
};

function releasesIn(body: unknown): Release[] {
  const releases = parseChangelog(body);
  if (!releases.length) throw new Error("The server could not read the release notes");
  return releases;
}

const RELEASE_NOTES: Read<Release[]> = {
  path: "/api/updates/changelog",
  due: { afterMs: ASK_AGAIN_AFTER_MS },
  answer: releasesIn,
  alwaysOfThisServer: true,
};

export interface LastUpdate { kind: "updated" | "rolled_back"; version: string; at: number }

const UNSEEN_UPDATE: Read<{ digest: LastUpdate | null }> = {
  path: "/api/updates/digest",
  due: { afterMs: Infinity },
  answer: (body) => body as { digest: LastUpdate | null },
  neverRemembered: true,
  alwaysOfThisServer: true,
};

export const useUpdateCheck = (isWanted: boolean): Shown<UpdateCheck> => useRead(isWanted ? UPDATE_CHECK : null);
export const useServerDescription = (isWanted: boolean): Shown<unknown> => useRead(isWanted ? SERVER_DESCRIPTION : null);
export const useReleaseNotes = (isWanted: boolean): Shown<Release[]> => useRead(isWanted ? RELEASE_NOTES : null);
export const useUnseenUpdate = (): LastUpdate | null => useRead(UNSEEN_UPDATE).value?.digest ?? null;
export const sendUpdateSeen = (): Promise<unknown> => sendTo(THIS_DEVICE, { path: "/api/updates/digest/seen", method: "POST", body: {} });

async function readLatestFeed(): Promise<LatestFeed> {
  const response = await fetch(LATEST_URL, { cache: "no-store", headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`${LATEST_URL} answered ${response.status}`);
  return parseLatestFeed(await response.json());
}

export function useLatestFeed(isWanted: boolean): Pick<Shown<LatestFeed>, "value" | "failed" | "askAgain"> {
  const { data, isError, refetch } = useQuery({
    queryKey: ["github", LATEST_URL], queryFn: isWanted ? readLatestFeed : skipToken, staleTime: ASK_AGAIN_AFTER_MS,
  }, useKeptAnswers());
  return { value: data ?? null, failed: isError, askAgain: async () => { await refetch({ cancelRefetch: false }); } };
}
