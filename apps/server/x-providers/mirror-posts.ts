import { postList, X_MESSAGES, type XPost, type XPostList } from "../x-research.ts";

export type Fits = (post: XPost) => boolean;

export const isBy = (handle: string): Fits => (post) => post.author.toLowerCase() === `@${handle.toLowerCase()}`;

export function mirroredPosts(site: string, newestFirst: readonly XPost[], asked: { limit: number; sinceId?: string; sort?: "latest" | "top" }, fits: Fits): XPostList {
  const { limit, sinceId } = asked;
  const oldest = newestFirst.at(-1)?.id;
  const reachesBack = oldest === undefined || (sinceId !== undefined && BigInt(oldest) <= BigInt(sinceId));
  const posts = newestFirst.filter(fits);
  if (asked.sort !== "top") posts.sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1));
  const answer = postList(posts, { limit, sinceId, more: !reachesBack });
  const note = [X_MESSAGES.fromMirror(site), sinceId !== undefined && answer.more && X_MESSAGES.gapLeft].filter(Boolean).join(" ");
  return { ...answer, note };
}
