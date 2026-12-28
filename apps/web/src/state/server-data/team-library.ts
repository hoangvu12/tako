import { THIS_DEVICE } from "@/lib/device-facts";
import type { GrokImportReply } from "../../../../../packages/shared/grok-marketplace";
import { snapshotArrays } from "../api";
import type { Bot } from "../store";
import { sendTo } from "./changes";
import type { Due } from "./read";
import { useRead, type Shown } from "./use-read";

interface ScoutResult {
  profile: { name: string; summary: string; stacks: string[] };
  suggestion: {
    manifest: {
      team: { members: Array<{ key: string; name: string; title: string; description: string; appearance: { color: string } }> };
    };
    reasons: Record<string, string>;
  };
}

interface DirectoryCandidate {
  slug: string;
  name: string;
  category: string;
  integrations: string[];
  prompt: string;
  detailUrl: string;
  matched: string[];
}

const ONLY_WHEN_THE_PERSON_ASKS: Due = { afterMs: Infinity };
const inFolder = (address: string, folder: string) => `/api/teams/scout${address}?cwd=${encodeURIComponent(folder)}`;

export const useScoutedFolder = (folder: string | null): Shown<ScoutResult> => useRead(folder === null ? null : {
  path: inFolder("", folder), due: ONLY_WHEN_THE_PERSON_ASKS, neverRemembered: true, answer: (body) => body as ScoutResult,
});

export const useMatchingCommunityBots = (folder: string | null): Shown<DirectoryCandidate[]> => useRead(folder === null ? null : {
  path: inFolder("/directory", folder), due: ONLY_WHEN_THE_PERSON_ASKS, neverRemembered: true,
  answer: (body) => snapshotArrays(body as { directory: DirectoryCandidate[] }, "directory").directory,
});

export const loadGrokTemplate = (url: string): Promise<GrokImportReply> => sendTo(THIS_DEVICE, { path: "/api/team-library/grok", method: "POST", body: { url } });
export const loadGithubTemplate = (url: string): Promise<unknown> => sendTo(THIS_DEVICE, { path: "/api/team-library/github", method: "POST", body: { url } });
export const addProjectTeam = (folder: string, manifest: ScoutResult["suggestion"]["manifest"]): Promise<{ bots: Bot[] }> =>
  sendTo(THIS_DEVICE, { path: `/api/teams/import?mode=project&cwd=${encodeURIComponent(folder)}`, method: "POST", body: manifest });
