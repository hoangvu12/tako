import { CardRefusal, type CardBase, type CardShape, type Source, type Sourced } from "./card.ts";
import { needed, readFields, readHttps, readList, readNumber, readSource, readText, SOURCE_FIELDS, withoutUndefined } from "./read.ts";

export type XVerified = "blue" | "business" | "government";

export interface XPerson {
  /** Without the @. */
  handle: string;
  name: string;
  face?: string;
  verified?: XVerified;
}

export interface XPhoto { url: string; alt?: string }

export interface XQuotedPost {
  url: string;
  author: XPerson;
  text: string;
  /** Milliseconds since 1970. */
  postedAt?: number;
  photos?: XPhoto[];
}

export interface XLinkBox { url: string; site: string; title: string; picture?: string }

export interface XPostCounts { replies?: number; reposts?: number; likes?: number; views?: number }
export interface XProfileCounts { following?: number; followers?: number }

export interface XPost {
  url: string;
  author: XPerson;
  text: string;
  /** Milliseconds since 1970. */
  postedAt?: number;
  /** The day alone, like 2026-12-25, where the time of day is not known. */
  postedOn?: string;
  /** Four at most. */
  photos?: XPhoto[];
  quoted?: XQuotedPost;
  linkBox?: XLinkBox;
  counts?: Sourced<XPostCounts>;
}

export interface XProfile {
  url: string;
  person: XPerson;
  banner?: string;
  bio?: string;
  place?: string;
  /** Milliseconds since 1970. */
  joinedAt?: number;
  counts?: Sourced<XProfileCounts>;
}

export type XCard = CardBase<"x"> & ({ post: XPost } | { profile: XProfile });

export interface XReadByBot {
  name: string;
  text?: string;
  postedAt?: number;
  photos?: XPhoto[];
  face?: string;
  banner?: string;
  bio?: string;
  place?: string;
  joinedAt?: number;
  postCounts?: XPostCounts;
  profileCounts?: XProfileCounts;
  source?: Source;
}

export type XAsked = { sentAt: number; read?: XReadByBot } & ({ post: string } | { profile: string });

export const MAX_X_PHOTOS = 4;
const DATE_AND_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/u;

function readWhen(value: unknown, at: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  const time = typeof value === "string" && DATE_AND_TIME.test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(time)) throw new CardRefusal(`${at}: must be a full date and time with its zone, like "2026-12-25T19:40:00Z".`);
  return time;
}

function readLines(value: unknown, at: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new CardRefusal(`${at}: must be text.`);
  return value.replace(/\r\n?/gu, "\n").replace(/[^\S\n]+/gu, " ").replace(/\n{3,}/gu, "\n\n").trim().slice(0, max) || undefined;
}

function readPhoto(value: unknown, at: string): XPhoto {
  const fields = readFields(value, ["url", "alt"], at);
  return withoutUndefined({ url: needed(readHttps(fields.url, `${at}.url`), `${at}.url`), alt: readText(fields.alt, `${at}.alt`, 1_000) });
}

function someCounts<Counts extends object>(counts: Counts): Counts | undefined {
  return Object.values(counts).some((count) => count !== undefined) ? withoutUndefined(counts) as Counts : undefined;
}

function readRead(value: unknown, now: number): XReadByBot | undefined {
  if (value === undefined || value === null) return undefined;
  const fields = readFields(value, ["name", "text", "posted_at", "replies", "reposts", "likes", "views", "photos", "face", "banner", "bio", "place", "joined_at", "following", "followers", "source"], "read");
  const count = (name: "replies" | "reposts" | "likes" | "views" | "following" | "followers") => readNumber(fields[name], `read.${name}`, { min: 0, whole: true });
  return withoutUndefined({
    name: needed(readText(fields.name, "read.name", 100), "read.name"),
    text: readLines(fields.text, "read.text", 4_000),
    postedAt: readWhen(fields.posted_at, "read.posted_at"),
    photos: fields.photos === undefined || fields.photos === null ? undefined : readList(fields.photos, "read.photos", MAX_X_PHOTOS).map((photo, index) => readPhoto(photo, `read.photos[${index}]`)),
    face: readHttps(fields.face, "read.face"),
    banner: readHttps(fields.banner, "read.banner"),
    bio: readLines(fields.bio, "read.bio", 400),
    place: readText(fields.place, "read.place", 100),
    joinedAt: readWhen(fields.joined_at, "read.joined_at"),
    postCounts: someCounts<XPostCounts>({ replies: count("replies"), reposts: count("reposts"), likes: count("likes"), views: count("views") }),
    profileCounts: someCounts<XProfileCounts>({ following: count("following"), followers: count("followers") }),
    source: readSource(fields.source, "read.source", now),
  });
}

const pageOnX = (url: string, readAt: number): Source => ({ name: "x.com", url, readAt });

export function postFromRead(url: string, handle: string, read: XReadByBot, now: number): XPost {
  return withoutUndefined({
    url,
    author: withoutUndefined({ handle, name: read.name, face: read.face }),
    text: needed(read.text, "read.text"),
    postedAt: read.postedAt,
    photos: read.photos,
    counts: read.postCounts && { ...read.postCounts, source: read.source ?? pageOnX(url, now) },
  });
}

export function profileFromRead(url: string, handle: string, read: XReadByBot, now: number): XProfile {
  return withoutUndefined({
    url,
    person: withoutUndefined({ handle, name: read.name, face: read.face }),
    banner: read.banner,
    bio: read.bio,
    place: read.place,
    joinedAt: read.joinedAt,
    counts: read.profileCounts && { ...read.profileCounts, source: read.source ?? pageOnX(url, now) },
  });
}

const COUNT_WORDS: [keyof XPostCounts, one: string, more: string][] = [["replies", "reply", "replies"], ["reposts", "repost", "reposts"], ["likes", "like", "likes"], ["views", "view", "views"]];
const counted = (count: number, one: string, more: string): string => `${new Intl.NumberFormat("en").format(count)} ${count === 1 ? one : more}`;

export const x: CardShape<XCard, XAsked> = {
  fieldsHelp: `x takes fields {post} or {profile}, and read? when X gave nothing. post: a post's address, like "https://x.com/NASA/status/1383141236567445505". profile: a handle, like "NASA". The app reads the post or the account from X without a sign-in. If it answers that X gave nothing, open the page in your browser and call again with the same post or profile and read: what you read there. For a post {name, text, posted_at?, replies?, reposts?, likes?, views?, photos?, face?}; for a profile {name, bio?, place?, joined_at?, following?, followers?, face?, banner?}. name: the account's display name. posted_at and joined_at: like "2026-12-25T19:40:00Z". photos: up to ${MAX_X_PHOTOS} of {url, alt?}. face, banner and photo url: https picture addresses from the page. source?: ${SOURCE_FIELDS}; left out, it is the page on x.com. Leave out what you did not read.`,
  parse(value, now) {
    const fields = readFields(value, ["post", "profile", "read"], "fields");
    const post = readText(fields.post, "post", 300);
    const profile = readText(fields.profile, "profile", 300);
    const read = readRead(fields.read, now);
    if (post !== undefined && profile === undefined) return withoutUndefined({ sentAt: now, post, read });
    if (profile !== undefined && post === undefined) return withoutUndefined({ sentAt: now, profile, read });
    throw new CardRefusal("fields: give post or profile, one of them.");
  },
  text(card) {
    if ("profile" in card) {
      const { person, bio, counts, url } = card.profile;
      const followers = counts?.followers === undefined ? "" : `, ${counted(counts.followers, "follower", "followers")}`;
      return [`${person.name} (@${person.handle}) on X${followers}`, ...(bio ? [bio] : []), url].join("\n");
    }
    const { author, text, counts, url } = card.post;
    const numbers = COUNT_WORDS.flatMap(([key, one, more]) => counts?.[key] === undefined ? [] : [counted(counts[key], one, more)]).join(", ");
    return [`${author.name} (@${author.handle}) on X:`, text, ...(numbers ? [numbers] : []), url].join("\n");
  },
};
