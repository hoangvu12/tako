import { setTimeout as delay } from "node:timers/promises";

import { postList, toPost, unavailable, X_MESSAGES, XResearchError, type XPost, type XPostList } from "../x-research.ts";
import { htmlText, httpGet, type HttpAnswer, type HttpOptions } from "./http.ts";
import { XSkip, type SearchInput, type UserPostsInput, type XProvider } from "./types.ts";

/** A public Nitter, a read-only front end of X run by volunteers. The only healthy one that answered programs in
 * December 2026: the others on https://status.d420.de put a browser check in front. */
export const NITTER_URL = "https://xcopy.uk";
const REQUEST_MS = 6_000;
const BUSY_WAIT_MS = 1_500;
const OPERATOR = /(?:^|\s)(-?[a-z_]+:\S+)/gi;

type Fits = (post: XPost) => boolean;
interface Asked { path: string; isSearch: boolean; fits: Fits; leftOut: string[] }
interface Listed { post: XPost; isPinned: boolean }

const isBy = (handle: string): Fits => (post) => post.author.toLowerCase() === `@${handle.toLowerCase()}`;

function dayFilter(value: string, fits: (posted: number, day: number) => boolean): Fits | undefined {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : Number.NaN;
  return Number.isNaN(day) ? undefined : (post) => post.createdAt !== undefined && fits(Date.parse(post.createdAt), day);
}

function atLeast(value: string, count: "likes" | "reposts" | "replies"): Fits | undefined {
  return /^\d+$/.test(value) ? (post) => (post[count] ?? 0) >= Number(value) : undefined;
}

function filterOf(operator: string): Fits | undefined {
  const [, name = "", value = ""] = /^([^:]+):(.+)$/.exec(operator.toLowerCase()) ?? [];
  switch (name) {
    case "since": return dayFilter(value, (posted, day) => posted >= day);
    case "until": return dayFilter(value, (posted, day) => posted < day);
    case "min_faves": return atLeast(value, "likes");
    case "min_retweets": return atLeast(value, "reposts");
    case "min_replies": return atLeast(value, "replies");
    case "filter": return value === "replies" ? (post) => post.isReply === true : undefined;
    case "-filter": return value === "replies" ? (post) => post.isReply !== true : undefined;
    default: return undefined;
  }
}

/** Nitter takes words, phrases and OR; an account's posts it searches on that account's own page. Any other operator of
 * X makes it find nothing, so dates, counts and replies are filtered here from what it gives. */
export function askedOfNitter(query: string, sort: SearchInput["sort"]): Asked {
  const handle = /(?:^|\s)from:@?(\w{1,15})(?=\s|$)/i.exec(query)?.[1];
  const operators = [...query.matchAll(OPERATOR)].map((match) => match[1]!).filter((operator) => operator.replace("@", "").toLowerCase() !== `from:${handle?.toLowerCase()}`);
  const filters = operators.map(filterOf);
  const isAsked: Fits = (post) => !handle || isBy(handle)(post);
  const fits: Fits = (post) => isAsked(post) && filters.every((filter) => !filter || filter(post));
  const leftOut = operators.filter((_, index) => !filters[index]);
  const words = query.replace(OPERATOR, " ").replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").trim();
  if (!words && !handle) throw new XSkip("not_for_this");
  if (!words) return { path: `/${handle}`, isSearch: false, fits, leftOut };
  return { path: `${handle ? `/${handle}` : ""}/search?f=${sort === "top" ? "top" : "tweets"}&q=${encodeURIComponent(words)}`, isSearch: true, fits, leftOut };
}

function textOf(html: string): string {
  return htmlText(html.replace(/<a href="(https?:\/\/[^"]+)"[^>]*>[^<]*<\/a>/g, "$1"));
}

function readItem(item: string): Listed | null {
  const [own = "", quote] = item.split(/<div class="quote[ "]/);
  const link = /class="tweet-link" href="\/(\w{1,15})\/status\/(\d+)/.exec(own);
  const text = /class="tweet-content[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(own)?.[1];
  if (!link || text === undefined) return null;
  const count = (icon: string) => new RegExp(`class="icon-${icon}"[^>]*></span>\\s*([\\d,]+)`).exec(item)?.[1]?.replaceAll(",", "");
  const quoted = quote && /class="quote-link" href="\/(\w{1,15})\/status\/(\d+)/.exec(quote);
  const post = toPost({
    id: link[2], username: link[1], authorName: htmlText(/class="fullname"[^>]*>([^<]*)</.exec(own)?.[1] ?? ""),
    createdAt: /class="tweet-date"><a [^>]*title="([^"]+)"/.exec(own)?.[1]?.replace(" · ", " "),
    text: textOf(text), isReply: own.includes('class="replying-to"'),
    replies: count("comment"), reposts: count("retweet"), likes: count("heart"), views: count("views"),
    quoted: quoted ? { id: quoted[2], username: quoted[1], text: textOf(/class="quote-text"[^>]*>([\s\S]*?)<\/div>/.exec(quote)?.[1] ?? "") } : undefined,
  });
  return post && { post, isPinned: own.includes('class="pinned"') };
}

function readPage(html: string): Listed[] {
  const listed = html.split('<div class="timeline-item').slice(1).map(readItem).filter((one) => one !== null);
  if (!listed.length && !html.includes("No items found")) throw unavailable();
  return listed;
}

export function createNitterProvider(options: HttpOptions & { busyWaitMs?: number } = {}): XProvider {
  const get = (path: string) => httpGet(`${NITTER_URL}${path}`, { timeoutMs: REQUEST_MS, ...options, headers: { accept: "text/html" }, returnsBusy: true });

  /** It answers 503 "No session is available" while its own X sessions are spent, often only for seconds. */
  async function read(path: string): Promise<HttpAnswer> {
    const first = await get(path);
    if (first.status !== 503) return first;
    await delay(options.busyWaitMs ?? BUSY_WAIT_MS);
    return get(path);
  }

  async function list(path: string, input: { limit: number; sinceId?: string; sort?: SearchInput["sort"] }, keep: Fits): Promise<XPostList> {
    const { status, text } = await read(path);
    if (status === 404) throw new XResearchError("not_found", X_MESSAGES.accountNotFound(path.split("/")[1]!));
    if (status !== 200) throw unavailable();
    const listed = readPage(text);
    const oldest = listed.filter((one) => !one.isPinned).at(-1)?.post.id;
    const reachesBack = input.sinceId === undefined ? listed.length === 0 : oldest === undefined || BigInt(oldest) <= BigInt(input.sinceId);
    const posts = listed.map((one) => one.post).filter(keep);
    if (input.sort !== "top") posts.sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1));
    const answer = postList(posts, { limit: input.limit, sinceId: input.sinceId, more: !reachesBack });
    const note = [X_MESSAGES.fromMirror("xcopy.uk"), input.sinceId !== undefined && answer.more && X_MESSAGES.gapLeft].filter(Boolean).join(" ");
    return { ...answer, note };
  }

  return {
    id: "nitter",
    emptyIsAnswer: false,
    async search(input: SearchInput) {
      const { path, isSearch, fits, leftOut } = askedOfNitter(input.query, input.sort);
      if (isSearch && input.sinceId !== undefined) throw new XSkip("not_for_this");
      const answer = await list(path, input, fits);
      const newest = answer.posts.find((post) => post.id === answer.newestId)?.createdAt;
      const found = newest ? X_MESSAGES.newestFound(newest) : input.sinceId === undefined && !answer.posts.length ? X_MESSAGES.nothingFound : undefined;
      const notes = [answer.note, isSearch && X_MESSAGES.searchIsBehind, found, leftOut.length && X_MESSAGES.leftOut(leftOut)];
      return { ...answer, note: notes.filter(Boolean).join(" ") };
    },
    userPosts(input: UserPostsInput) {
      const isOwn = isBy(input.handle);
      return list(`/${input.handle}${input.includeReplies ? "/with_replies" : ""}`, input, (post) => isOwn(post) && (input.includeReplies || !post.isReply));
    },
  };
}
