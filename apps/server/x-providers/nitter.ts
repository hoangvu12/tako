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

interface Asked { path: string; isSearch: boolean; leftOut: string[] }
interface Listed { post: XPost; isPinned: boolean }

/** Nitter takes words, phrases and OR; an account's posts it searches on that account's own page. Any other operator of
 * X makes it find nothing. */
export function askedOfNitter(query: string, sort: SearchInput["sort"]): Asked {
  const handle = /(?:^|\s)from:@?(\w{1,15})(?=\s|$)/i.exec(query)?.[1];
  const leftOut = [...query.matchAll(OPERATOR)].map((match) => match[1]!).filter((operator) => operator.replace("@", "").toLowerCase() !== `from:${handle?.toLowerCase()}`);
  const words = query.replace(OPERATOR, " ").replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").trim();
  if (!words && !handle) throw new XSkip("not_for_this");
  if (!words) return { path: `/${handle}`, isSearch: false, leftOut };
  return { path: `${handle ? `/${handle}` : ""}/search?f=${sort === "top" ? "top" : "tweets"}&q=${encodeURIComponent(words)}`, isSearch: true, leftOut };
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

  async function list(path: string, input: { limit: number; sinceId?: string; sort?: SearchInput["sort"] }, notes: string[], keep: (post: XPost) => boolean): Promise<XPostList> {
    const { status, text } = await read(path);
    if (status === 404) throw new XResearchError("not_found", X_MESSAGES.accountNotFound(path.split("/")[1]!));
    if (status !== 200) throw unavailable();
    const listed = readPage(text);
    const oldest = listed.filter((one) => !one.isPinned).at(-1)?.post.id;
    const reachesBack = input.sinceId === undefined ? listed.length === 0 : oldest === undefined || BigInt(oldest) <= BigInt(input.sinceId);
    const note = [X_MESSAGES.fromMirror("xcopy.uk"), ...notes].join(" ");
    const posts = listed.map((one) => one.post).filter(keep);
    if (input.sort !== "top") posts.sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1));
    return postList(posts, { limit: input.limit, sinceId: input.sinceId, more: !reachesBack, note });
  }

  return {
    id: "nitter",
    emptyIsAnswer: false,
    async search(input: SearchInput) {
      const { path, isSearch, leftOut } = askedOfNitter(input.query, input.sort);
      if (isSearch && input.sinceId !== undefined) throw new XSkip("not_for_this");
      return list(path, input, [...(isSearch ? [X_MESSAGES.searchIsBehind] : []), ...(leftOut.length ? [X_MESSAGES.leftOut(leftOut)] : [])], () => true);
    },
    userPosts(input: UserPostsInput) {
      const isOwn = (post: XPost) => post.author.toLowerCase() === `@${input.handle.toLowerCase()}`;
      return list(`/${input.handle}${input.includeReplies ? "/with_replies" : ""}`, input, [], (post) => isOwn(post) && (input.includeReplies || !post.isReply));
    },
  };
}
