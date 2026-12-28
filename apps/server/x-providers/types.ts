import type { ServiceCredential } from "../service-credentials.ts";
import type { XPostList, XPostWithReplies, XProfile } from "../x-research.ts";

export type XProviderId = "session" | "syndication" | "oembed" | "fxtwitter" | "nitter" | "treg";
export type XAction = "search" | "userPosts" | "post" | "profile";

export interface XCall {
  botId: string;
  threadId?: string;
  credential: ServiceCredential | null;
  signal?: AbortSignal;
}

export interface SearchInput { query: string; sort: "latest" | "top"; limit: number; sinceId?: string }
export interface UserPostsInput { handle: string; limit: number; sinceId?: string; includeReplies: boolean }
export interface PostInput { id: string; handle?: string; replies: boolean }

export interface XProvider {
  readonly id: XProviderId;
  readonly emptyIsAnswer: boolean;
  /** Its answers differ per person (their own X sign-in), so they are cached apart. */
  readonly personal?: boolean;
  search?(input: SearchInput, call: XCall): Promise<XPostList>;
  userPosts?(input: UserPostsInput, call: XCall): Promise<XPostList>;
  post?(input: PostInput, call: XCall): Promise<XPostWithReplies>;
  profile?(handle: string, call: XCall): Promise<XProfile>;
}

export type XSkipReason = "not_set_up" | "not_for_this" | "paced" | "cooling_down" | "signed_out" | "daily_cap" | "busy";

export class XSkip extends Error {
  readonly reason: XSkipReason;
  readonly tell?: string;
  constructor(reason: XSkipReason, tell?: string) {
    super(reason);
    this.name = "XSkip";
    this.reason = reason;
    if (tell) this.tell = tell;
  }
}
