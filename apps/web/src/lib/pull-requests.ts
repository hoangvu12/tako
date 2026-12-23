import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { pullRequestKey, type PullRequest } from "../../../../packages/shared/pull-request";
import { api } from "@/state/api";
import type { GithubRef } from "./github-refs";

const REFRESH_MS = 120_000;
const STALE_MS = 115_000;
const ANSWERED = "dusk-pull-requests-answered";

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

export function pullRequestsAnswered(): boolean {
  try { return localStorage.getItem(ANSWERED) === "1"; } catch { return false; }
}

function noteAnswered(answered: boolean): void {
  try {
    if (answered) localStorage.setItem(ANSWERED, "1");
    else localStorage.removeItem(ANSWERED);
  } catch {}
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
