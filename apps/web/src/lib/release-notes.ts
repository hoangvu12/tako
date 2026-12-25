import { useEffect, useState } from "react";

import { api } from "@/state/store";
import { compareVersions } from "../../../../packages/shared/update-guard";
import { GITHUB_RELEASES_URL, LATEST_URL, RELEASE_KINDS, parseChangelog, parseGitHubReleases, parseLatestFeed, releasesBetween, releasesFor, type LatestFeed, type Release, type ReleaseArea, type ReleaseItem, type ReleaseKind } from "../../../../packages/shared/release-notes";
import { savedHereIfAllowed, type SavedStorage } from "@/lib/saved";

export type { LatestFeed, Release, ReleaseArea, ReleaseIcon, ReleaseItem, ReleaseKind } from "../../../../packages/shared/release-notes";

export const DESKTOP_AREAS: readonly ReleaseArea[] = ["desktop", "server", "cli"];
export const PHONE_AREAS: readonly ReleaseArea[] = ["phone", "server"];

const readDirect = async (fetchImpl: typeof fetch, url: string) => {
  const response = await fetchImpl(url, { cache: "no-store", headers: { accept: "application/json" } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
};

let releasesRead: Promise<Release[]> | null = null;

export function loadReleases(options: { native?: boolean; fetch?: typeof fetch } = {}): Promise<Release[]> {
  const fetchImpl = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const viaServer = () => api<{ releases?: unknown }>("/api/updates/changelog", { background: true, timeoutMs: 15_000 }).then(parseChangelog);
  const direct = () => readDirect(fetchImpl, GITHUB_RELEASES_URL).then(parseGitHubReleases);
  releasesRead ??= (options.native ? direct().catch(viaServer) : viaServer())
    .catch(() => [] as Release[])
    .then((list) => { if (!list.length) releasesRead = null; return list; });
  return releasesRead;
}

export function resetReleasesForTests() { releasesRead = null; }

export function useReleases(areas: readonly ReleaseArea[]): Release[] | null {
  const [releases, setReleases] = useState<Release[] | null>(null);
  useEffect(() => {
    let active = true;
    void loadReleases().then((list) => { if (active) setReleases(list); });
    return () => { active = false; };
  }, []);
  return releases ? releasesFor(releases, areas) : null;
}

export async function loadLatestFeed(fetchImpl: typeof fetch = (...args) => fetch(...args)): Promise<LatestFeed | null> {
  try {
    const body = await readDirect(fetchImpl, LATEST_URL);
    return body ? parseLatestFeed(body) : null;
  } catch {
    return null;
  }
}

const seenKey = (surface: string) => `tako-whats-new:${surface}` as const;

export function updatedFrom(surface: string, current: string, store: SavedStorage | null | undefined = savedHereIfAllowed()): string | null {
  if (!/^\d+\.\d+\.\d+$/.test(current) || !store) return null;
  let before: string | null = null;
  try { before = store.getItem(seenKey(surface)); } catch { return null; }
  if (before === current) return null;
  try { store.setItem(seenKey(surface), current); } catch { /* says it again next launch */ }
  return before && compareVersions(current, before) > 0 ? before : null;
}

const launches = new Map<string, string | null>();

/** updatedFrom, asked once per page load: a second ask (React's strict mode runs effects twice) gets the same answer */
export function updatedThisLaunch(surface: string, current: string): string | null {
  if (!launches.has(surface)) launches.set(surface, updatedFrom(surface, current));
  return launches.get(surface) ?? null;
}

export function resetLaunchesForTests() { launches.clear(); }

export function notesForUpdate(releases: readonly Release[], areas: readonly ReleaseArea[], from: string | null, to: string): Release[] {
  const between = releasesBetween(releasesFor(releases, areas), from, to);
  return dedupeNotes(from ? between : between.filter((release) => release.version === to));
}

function dedupeNotes(releases: readonly Release[]): Release[] {
  const seen = new Set<string>();
  return releases
    .map((release) => ({ ...release, items: release.items.filter((item) => {
      const key = item.text.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }) }))
    .filter((release) => release.items.length > 0);
}

export const WHATS_NEW_EVERY = 5;

export function crossesMilestone(from: string, to: string): boolean {
  const [fromMajor, fromMinor, fromPatch] = from.split(".").map(Number) as [number, number, number];
  const [toMajor, toMinor, toPatch] = to.split(".").map(Number) as [number, number, number];
  if (compareVersions(to, from) <= 0) return false;
  if (fromMajor !== toMajor || fromMinor !== toMinor) return true;
  return Math.floor(toPatch / WHATS_NEW_EVERY) > Math.floor(fromPatch / WHATS_NEW_EVERY);
}

export interface PendingUpdate { from: string | null; to: string }

const pendingKey = (surface: string) => `tako-whats-new:pending:${surface}` as const;
const toldKey = (surface: string) => `tako-whats-new:told:${surface}` as const;
const digestKey = (surface: string) => `tako-whats-new:digest:${surface}` as const;
const shownKey = (surface: string) => `tako-whats-new:shown:${surface}` as const;

/** a release told with no notes shown, whose notes are owed once to a surface that never showed any */
export const OWED_WITHOUT_NOTES = "0.2.37";
const isVersion = (value: unknown): value is string => typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value);

interface Digest { from: string | null; last: string | null }

function readDigest(store: SavedStorage, surface: string): Digest {
  try {
    const raw = JSON.parse(store.getItem(digestKey(surface)) ?? "null") as { from?: unknown; last?: unknown } | null;
    return { from: isVersion(raw?.from) ? raw.from : null, last: isVersion(raw?.last) ? raw.last : null };
  } catch {
    return { from: null, last: null };
  }
}

export function updateToTell(surface: string, updated: string | null, before: string | null, store: SavedStorage | null | undefined = savedHereIfAllowed()): PendingUpdate | null {
  if (!store) return null;
  try {
    const told = store.getItem(toldKey(surface));
    if (isVersion(updated) && updated !== told) {
      const digest = readDigest(store, surface);
      if (digest.last !== updated) {
        const next: Digest = { from: digest.from ?? (isVersion(before) ? before : null), last: updated };
        store.setItem(digestKey(surface), JSON.stringify(next));
        if (isVersion(before) && crossesMilestone(before, updated)) store.setItem(pendingKey(surface), JSON.stringify({ from: next.from, to: updated }));
      }
    }
    const pending = JSON.parse(store.getItem(pendingKey(surface)) ?? "null") as { from?: unknown; to?: unknown } | null;
    if (pending && isVersion(pending.to) && pending.to !== told) return { from: isVersion(pending.from) ? pending.from : null, to: pending.to };
    if (told === OWED_WITHOUT_NOTES && !store.getItem(shownKey(surface))) return { from: null, to: OWED_WITHOUT_NOTES };
    return null;
  } catch {
    return null;
  }
}

export function updateTold(surface: string, version: string, store: SavedStorage | null | undefined = savedHereIfAllowed()): void {
  try {
    store?.setItem(toldKey(surface), version);
    store?.setItem(shownKey(surface), version);
    store?.removeItem(pendingKey(surface));
    store?.setItem(digestKey(surface), JSON.stringify({ from: null, last: version }));
  } catch { /* asks again next launch */ }
}

export const NOTES_SHOWN_FIRST = 5;

export interface NoteGroup { kind: ReleaseKind | null; items: ReleaseItem[] }

export function changesIn(releases: readonly Release[]): ReleaseItem[] {
  return releases.flatMap((release) => release.items);
}

export function groupChanges(items: readonly ReleaseItem[]): NoteGroup[] {
  if (!items.some((item) => item.kind)) return items.length ? [{ kind: null, items: [...items] }] : [];
  return RELEASE_KINDS.flatMap((kind) => {
    const inKind = items.filter((item) => (item.kind ?? "better") === kind);
    return inKind.length ? [{ kind, items: inKind }] : [];
  });
}
