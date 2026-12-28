import { at, firstCount, firstText, isRow, timeOf, toPost, unavailable, X_MESSAGES, XResearchError, type XPost, type XPostRef, type XPostWithReplies, type XProfile } from "../x-research.ts";
import { httpGet, parseJson, type HttpOptions } from "./http.ts";
import type { PostInput, XProvider } from "./types.ts";

type Row = Record<string, unknown>;

/** api.fxtwitter.com is FxEmbed's public mirror of X, run by volunteers: {user} for an account, {tweet} for a post,
 * times in seconds, and on its bad days a 404 "User not found" for an account that exists, or a 5xx (seen December 2026). */
export const MIRROR_URL = "https://api.fxtwitter.com";

const sameHandle = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();

export const mirrorPostUrl = ({ id, handle }: XPostRef) => `${MIRROR_URL}/${handle ?? "i"}/status/${id}`;
export const mirrorAccountUrl = (handle: string) => `${MIRROR_URL}/${handle}`;

function theAskedPost(tweet: unknown, { id, handle }: XPostRef): Row | undefined {
  if (!isRow(tweet) || tweet.id !== id) return undefined;
  return handle === undefined || sameHandle(at(tweet, "author", "screen_name"), handle) ? tweet : undefined;
}

export const mirrorTweet = (body: unknown, ref: XPostRef) => theAskedPost(at(body, "tweet"), ref);

export function mirrorUser(body: unknown, handle: string): Row | undefined {
  const user = at(body, "user");
  return isRow(user) && sameHandle(user.screen_name, handle) ? user : undefined;
}

const toMirroredPost = (row: Row): XPost | null => toPost({ ...row, quoted: row.quote, isReply: Boolean(row.replying_to) });

async function ask(url: string, missing: string, options: HttpOptions): Promise<unknown> {
  const answer = await httpGet(url, { ...options, headers: { accept: "application/json" } });
  if (answer.status === 404) throw new XResearchError("not_found", missing);
  if (answer.status !== 200) throw unavailable();
  return parseJson(answer.text);
}

export function createFxTwitterProvider(options: HttpOptions = {}): XProvider {
  const note = X_MESSAGES.fromMirror("fxtwitter.com");
  return {
    id: "fxtwitter",
    emptyIsAnswer: false,
    async post(input: PostInput): Promise<XPostWithReplies> {
      const url = input.replies ? `${MIRROR_URL}/2/conversation/${input.id}?ranking_mode=likes` : mirrorPostUrl(input);
      const body = await ask(url, X_MESSAGES.postNotFound, options);
      const row = input.replies ? theAskedPost(at(body, "status"), input) : mirrorTweet(body, input);
      const post = row && toMirroredPost(row);
      if (!post) throw unavailable();
      if (!input.replies) return { note, post };
      const listed = at(body, "replies");
      const replies = (Array.isArray(listed) ? listed : []).filter(isRow).map(toMirroredPost).filter((reply) => reply !== null);
      if (!replies.length && post.replies !== 0) return { note, post };
      return { note, post, replies, moreReplies: firstText(at(body, "cursor", "bottom")) !== undefined };
    },
    async profile(handle: string): Promise<XProfile> {
      const user = mirrorUser(await ask(mirrorAccountUrl(handle), X_MESSAGES.accountNotOnMirror(handle), options), handle);
      if (!user) throw unavailable();
      const verified = at(user, "verification", "verified");
      return {
        note,
        handle: `@${String(user.screen_name)}`,
        name: firstText(user.name),
        bio: firstText(user.description),
        location: firstText(user.location),
        website: firstText(at(user, "website", "url")),
        followers: firstCount(user.followers),
        following: firstCount(user.following),
        posts: firstCount(user.tweets, user.statuses),
        verified: typeof verified === "boolean" ? verified : undefined,
        createdAt: timeOf(user.joined),
        url: `https://x.com/${String(user.screen_name)}`,
      };
    },
  };
}
