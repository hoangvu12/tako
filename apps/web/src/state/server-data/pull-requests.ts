import { useCallback, useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react";
import type { QueryClient } from "@tanstack/react-query";

import { cutPullRequests } from "../../../../../packages/shared/formatted-reply";
import type { GithubRef } from "../../../../../packages/shared/github-refs";
import { savedHere } from "@/lib/saved";
import { pullRequestKey, type PullRequest, type PullRequestAddress } from "../../../../../packages/shared/pull-request";
import { useKeptAnswers } from "./kept-answers";
import { keyOf, type Kept, type Read } from "./read";
import { useAskedDevice, useRead } from "./use-read";

const GITHUB_SENDS_NO_EVENT_MS = 115_000;
const ASK_EVERY_MS = 120_000;
const ANSWERED = "tako-pull-requests-answered";

interface LinkingMessage { threadId: string; messageId: string }
interface Answer { pullRequest: PullRequest | null }
type Known = PullRequest | "unasked" | "unreadable";

const isOver = (pull: Known | null) => pull !== null && typeof pull !== "string" && (pull.state === "merged" || pull.state === "closed");

const pathOf = ({ owner, repo, number }: PullRequestAddress, { threadId, messageId }: LinkingMessage) =>
  `/api/threads/${threadId}/messages/${messageId}/pull-request?owner=${owner}&repo=${repo}&number=${number}`;

const pullRequestAt = (path: string): Read<Answer> => ({
  path,
  due: { afterMs: GITHUB_SENDS_NO_EVENT_MS },
  answer: (body) => ({ pullRequest: (body as Answer).pullRequest ?? null }),
  whileRunning: { isRunning: ({ pullRequest }) => pullRequest !== null && !isOver(pullRequest), askEveryMs: ASK_EVERY_MS },
});

function knownAt(answers: QueryClient, device: string, path: string): Known {
  const kept = answers.getQueryState<Kept<Answer>>(keyOf(device, { path }));
  if (kept?.data) return kept.data.answer.pullRequest ?? "unreadable";
  const hasFailedBefore = Boolean(kept?.errorUpdateCount);
  return hasFailedBefore ? "unreadable" : "unasked";
}

function useKnown<Seen extends Known | string>(paths: readonly string[], see: (known: (path: string) => Known) => Seen): Seen {
  const answers = useKeptAnswers(), device = useAskedDevice();
  const isWatching = paths.length > 0;
  const subscribe = useCallback((listener: () => void) => (isWatching ? answers.getQueryCache().subscribe(listener) : () => {}), [answers, isWatching]);
  const now = () => see((path) => knownAt(answers, device, path));
  return useSyncExternalStore(subscribe, now, now);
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

export function usePullRequestCards(text: string, threadId: string, messageId: string): ReadonlySet<string> {
  const [answers] = useState(pullRequestsAnswered);
  const linked = useMemo(() => cutPullRequests({ text, start: 0 }, "all").flatMap((block) =>
    block.kind === "pull" ? [{ key: pullRequestKey(block.pull), path: pathOf(block.pull, { threadId, messageId }) }] : []), [text, threadId, messageId]);
  const paths = useMemo(() => linked.map(({ path }) => path), [linked]);
  const shown = useKnown(paths, (known) => linked.filter(({ path }) => {
    const pull = known(path);
    return typeof pull !== "string" || (pull === "unasked" && answers);
  }).map(({ key }) => key).join(" "));
  return useMemo(() => new Set(shown ? shown.split(" ") : []), [shown]);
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

const isInFront = () => document.visibilityState === "visible" && document.hasFocus();
function onFrontChange(listener: () => void): () => void {
  window.addEventListener("focus", listener);
  window.addEventListener("blur", listener);
  document.addEventListener("visibilitychange", listener);
  return () => {
    window.removeEventListener("focus", listener);
    window.removeEventListener("blur", listener);
    document.removeEventListener("visibilitychange", listener);
  };
}

export function usePullRequest(ref: GithubRef | null, message: LinkingMessage | undefined): { pull: PullRequest | undefined; unreadable: boolean; place: (node: Element | null) => void } {
  const [node, place] = useState<Element | null>(null);
  const isOnScreen = useOnScreen(node), isWindowInFront = useSyncExternalStore(onFrontChange, isInFront, () => false);
  const path = ref?.kind === "pull" && ref.number && message ? pathOf({ owner: ref.owner, repo: ref.repo, number: ref.number }, message) : undefined;
  const known = useKnown(path ? [path] : [], (knownBy) => (path ? knownBy(path) : "unreadable"));
  const isAsking = path !== undefined && isOnScreen && isWindowInFront && !isOver(known);
  const { value, isNewest, askAgain } = useRead(isAsking ? pullRequestAt(path) : null);

  const askAgainIfFailedOrOld = useEffectEvent(() => { if (!isNewest) void askAgain(); });
  useEffect(() => {
    if (!isAsking) return;
    askAgainIfFailedOrOld();
    const ask = () => askAgainIfFailedOrOld();
    window.addEventListener("focus", ask);
    window.addEventListener("online", ask);
    return () => {
      window.removeEventListener("focus", ask);
      window.removeEventListener("online", ask);
    };
  }, [isAsking, path]);
  useEffect(() => { if (value) noteAnswered(value.pullRequest !== null); }, [value]);

  return { pull: typeof known === "string" ? undefined : known, unreadable: known === "unreadable", place };
}
