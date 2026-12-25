import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { pullRequestKey, type PullRequest } from "../../../../packages/shared/pull-request";
import { api } from "@/state/api";
import { cutPullRequests } from "./formatted-reply";
import type { GithubRef } from "./github-refs";
import { savedHere } from "@/lib/saved";

const REFRESH_MS = 120_000;
const STALE_MS = 115_000;
const ANSWERED = "tako-pull-requests-answered";

type Known = PullRequest | "unasked" | "unreadable";

interface Entry {
  value: Known;
  at: number;
  asking: boolean;
  listeners: Set<() => void>;
}

interface LinkingMessage { threadId: string; messageId: string }

const entries = new Map<string, Entry>();

function entryOf(key: string): Entry {
  let entry = entries.get(key);
  if (!entry) entries.set(key, entry = { value: "unasked", at: 0, asking: false, listeners: new Set() });
  return entry;
}

function pullRequestsAnswered(): boolean {
  try { return savedHere().getItem(ANSWERED) === "1"; } catch { return false; }
}

function noteAnswered(answered: boolean): void {
  try {
    if (answered) savedHere().setItem(ANSWERED, "1");
    else savedHere().removeItem(ANSWERED);
  } catch {}
}

export function usePullRequestCards(text: string, threadId: string): ReadonlySet<string> {
  const [answers] = useState(pullRequestsAnswered);
  const linked = useMemo(() => [...new Set(cutPullRequests({ text, start: 0 }, "all").flatMap((block) => block.kind === "pull" ? [pullRequestKey(block.pull)] : []))], [text]);
  const subscribe = useCallback((listener: () => void) => {
    const watched = linked.map((key) => entryOf(`${threadId} ${key}`).listeners);
    for (const listeners of watched) listeners.add(listener);
    return () => { for (const listeners of watched) listeners.delete(listener); };
  }, [linked, threadId]);
  const shown = useSyncExternalStore(subscribe, () => linked.filter((key) => {
    const { value } = entryOf(`${threadId} ${key}`);
    return typeof value !== "string" || (value === "unasked" && answers);
  }).join(" "), () => "");
  return useMemo(() => new Set(shown ? shown.split(" ") : []), [shown]);
}

const settled = (value: Known): boolean => typeof value !== "string" && (value.state === "merged" || value.state === "closed");

async function refresh(entry: Entry, path: string): Promise<void> {
  if (entry.asking || settled(entry.value) || Date.now() - entry.at < STALE_MS) return;
  entry.asking = true;
  entry.at = Date.now();
  try {
    const { pullRequest } = await api<{ pullRequest: PullRequest | null }>(path);
    noteAnswered(pullRequest !== null);
    entry.value = pullRequest ?? "unreadable";
  } catch {
    if (typeof entry.value === "string") {
      entry.value = "unreadable";
      entry.at = 0;
    }
  }
  entry.asking = false;
  for (const listener of entry.listeners) listener();
}

function useOnScreen(node: Element | null): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") return setShown(true);
    const observer = new IntersectionObserver((changes) => setShown(changes.at(-1)!.isIntersecting));
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return shown;
}

export function usePullRequest(ref: GithubRef | null, message: LinkingMessage | undefined): { pull: PullRequest | undefined; unreadable: boolean; place: (node: Element | null) => void } {
  const [node, place] = useState<Element | null>(null);
  const onScreen = useOnScreen(node);
  const key = ref?.kind === "pull" && ref.number && message ? `${message.threadId} ${pullRequestKey({ owner: ref.owner, repo: ref.repo, number: ref.number })}` : "";
  const path = key ? `/api/threads/${message!.threadId}/messages/${message!.messageId}/pull-request?owner=${ref!.owner}&repo=${ref!.repo}&number=${ref!.number}` : "";
  const subscribe = useCallback((listener: () => void) => {
    if (!key) return () => {};
    const { listeners } = entryOf(key);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, [key]);
  const known = useSyncExternalStore<Known>(subscribe, () => (key ? entryOf(key).value : "unreadable"), () => "unasked");
  const finished = settled(known);
  useEffect(() => {
    if (!key || !onScreen || finished) return;
    const ask = () => {
      if (document.visibilityState === "visible" && document.hasFocus()) void refresh(entryOf(key), path);
    };
    ask();
    const timer = setInterval(() => {
      if (entryOf(key).value !== "unreadable") ask();
    }, REFRESH_MS);
    window.addEventListener("focus", ask);
    window.addEventListener("online", ask);
    document.addEventListener("visibilitychange", ask);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", ask);
      window.removeEventListener("online", ask);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [key, path, onScreen, finished]);
  return { pull: typeof known === "string" ? undefined : known, unreadable: known === "unreadable", place };
}
