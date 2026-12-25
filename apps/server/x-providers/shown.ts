// A post or an account as a card shows it, read without a sign-in: X's embed backends (the account's timeline at
// syndication.twitter.com/srv/timeline-profile, one post at cdn.syndication.twimg.com/tweet-result), x.com's own page,
// then the documented oEmbed endpoint, which knows the author, the text and the day only.
import type { Source } from "../../../packages/shared/cards/card.ts";
import { withoutUndefined } from "../../../packages/shared/cards/read.ts";
import { MAX_X_PHOTOS, type XLinkBox, type XPerson, type XPhoto, type XPost, type XProfile, type XQuotedPost, type XVerified } from "../../../packages/shared/cards/x.ts";
import { at, firstText, isRow, postRow, toPost, type XPostRef } from "../x-research.ts";
import { toProfile } from "./graphql.ts";
import { htmlText } from "./http.ts";
import { OEMBED_URL, readEmbed } from "./oembed.ts";
import { SYNDICATION_URL, syndicationToken } from "./syndication.ts";
import { embeddedAnswers } from "./xpage.ts";

type Row = Record<string, unknown>;

/** The body of a 200 answer, or null. */
export type XGet = (url: string, accept: "json" | "html") => Promise<string | null>;

export const TIMELINE_URL = "https://syndication.twitter.com/srv/timeline-profile/screen-name";

const firstRows = (...lists: unknown[]): Row[] => (lists.find((list) => Array.isArray(list) && list.length > 0) as unknown[] | undefined)?.filter(isRow) ?? [];

function address(schemes: RegExp, ...values: unknown[]): string | undefined {
  const url = firstText(...values);
  return url && schemes.test(url) ? url : undefined;
}
const picture = (...values: unknown[]) => address(/^https:\/\//, ...values);
const page = (...values: unknown[]) => address(/^https?:\/\//, ...values);
const timeOf = (iso: string | undefined) => iso === undefined ? undefined : Date.parse(iso);

function verifiedOf(user: unknown): XVerified | undefined {
  const type = firstText(at(user, "verified_type"), at(user, "verification", "verified_type"), at(user, "legacy", "verified_type"))?.toLowerCase();
  if (type === "business" || type === "government") return type;
  return (at(user, "is_blue_verified") ?? at(user, "verification", "is_blue_verified")) === true ? "blue" : undefined;
}

function personOf(user: unknown, handle: string, name: string | undefined): XPerson {
  const face = picture(at(user, "profile_image_url_https"), at(user, "avatar", "image_url"), at(user, "legacy", "profile_image_url_https"));
  return withoutUndefined({ handle, name: name ?? handle, face: face?.replace(/_normal(\.\w+)$/, "_200x200$1"), verified: verifiedOf(user) });
}

function photosOf(row: Row): XPhoto[] | undefined {
  const photos = firstRows(row.mediaDetails, row.media_entities2, at(row, "extended_entities", "media"), at(row, "entities", "media")).flatMap((media) => {
    const url = picture(media.media_url_https);
    return url ? [withoutUndefined({ url, alt: firstText(media.ext_alt_text) })] : [];
  });
  return photos.length ? photos.slice(0, MAX_X_PHOTOS) : undefined;
}

const linksOf = (row: Row) => firstRows(at(row, "note_tweet", "note_tweet_results", "result", "entity_set", "urls"), at(row, "entities", "urls"));

function withFullAddresses(text: string, links: Row[]): string {
  return links.reduce((shown, link) => typeof link.url === "string" && typeof link.expanded_url === "string" ? shown.replaceAll(link.url, link.expanded_url) : shown, text);
}

const LAST_ADDRESS = /\s*(https?:\/\/\S+)$/;

function withoutLastAddresses(text: string, shownBelow: (address: string) => boolean): string {
  const last = LAST_ADDRESS.exec(text);
  return last && shownBelow(last[1]!) ? withoutLastAddresses(text.slice(0, last.index), shownBelow) : text;
}

const SHORT_LINK = /^https:\/\/t\.co\//;

function linkBoxOf(row: Row): XLinkBox | undefined {
  const given = at(row, "card", "legacy", "binding_values") ?? at(row, "card", "binding_values");
  const values: Row = Array.isArray(given) ? Object.fromEntries(given.filter(isRow).map((one) => [one.key, one.value])) : isRow(given) ? given : {};
  const text = (key: string) => firstText(at(values, key, "string_value"));
  const short = firstText(at(row, "card", "legacy", "url"), at(row, "card", "url"));
  const url = page(linksOf(row).find((link) => link.url === short)?.expanded_url, text("card_url"), short);
  const title = text("title");
  const site = text("vanity_url") ?? text("domain");
  if (!url || !title || !site) return undefined;
  const pictures = ["thumbnail_image_large", "summary_photo_image_large", "photo_image_full_size_large", "thumbnail_image_original"].map((key) => at(values, key, "image_value", "url"));
  return withoutUndefined({ url, site, title, picture: picture(...pictures) });
}

function partsOf(raw: unknown, knownHandle?: string) {
  const post = toPost(raw, knownHandle);
  const row = postRow(raw);
  if (!post || !row || post.author === "@unknown") return null;
  const photos = photosOf(row);
  const quoted: XQuotedPost = withoutUndefined({
    url: post.url,
    author: personOf(isRow(row.user) ? row.user : at(row, "core", "user_results", "result"), post.author.slice(1), post.authorName),
    text: "",
    postedAt: timeOf(post.createdAt),
    photos,
  });
  return { post, row, quoted, text: htmlText(withFullAddresses(post.text, linksOf(row))) };
}

const onX = (url: string, readAt: number): Source => ({ name: "X", url, readAt });

export function shownPost(raw: unknown, readAt: number, knownHandle?: string): XPost | null {
  const parts = partsOf(raw, knownHandle);
  if (!parts) return null;
  const { post, row } = parts;
  const below = partsOf([row.quoted_tweet, row.quoted_status, at(row, "quoted_status_result", "result"), at(row, "quoted_tweet_results", "result")].find(isRow));
  const quoted = below ? { ...below.quoted, text: withoutLastAddresses(below.text, (last) => below.quoted.photos !== undefined && SHORT_LINK.test(last)) } : undefined;
  const linkBox = linkBoxOf(row);
  const quotedId = below?.post.id;
  const text = withoutLastAddresses(parts.text, (last) => (parts.quoted.photos !== undefined && SHORT_LINK.test(last)) || (quotedId !== undefined && last.endsWith(`/status/${quotedId}`)) || last === linkBox?.url);
  const counts = withoutUndefined({ replies: post.replies, reposts: post.reposts, likes: post.likes, views: post.views });
  return withoutUndefined({
    ...parts.quoted,
    text,
    quoted,
    linkBox,
    counts: Object.keys(counts).length ? { ...counts, source: onX(post.url, readAt) } : undefined,
  });
}

export function shownProfile(user: unknown, readAt: number): XProfile | null {
  const profile = toProfile(isRow(user) && typeof user.screen_name === "string" ? { legacy: user } : user);
  if (!profile) return null;
  const bioLinks = firstRows(at(user, "profile_bio", "entities", "description", "urls"), at(user, "entities", "description", "urls"));
  const counts = withoutUndefined({ following: profile.following, followers: profile.followers });
  return withoutUndefined({
    url: profile.url,
    person: personOf(user, profile.handle.slice(1), profile.name),
    banner: picture(at(user, "profile_banner_url"), at(user, "banner", "image_url"), at(user, "legacy", "profile_banner_url")),
    bio: profile.bio === undefined ? undefined : htmlText(withFullAddresses(profile.bio, bioLinks)),
    place: profile.location,
    joinedAt: timeOf(profile.createdAt),
    counts: Object.keys(counts).length ? { ...counts, source: onX(profile.url, readAt) } : undefined,
  });
}

function json(text: string | null): unknown {
  try {
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

const NEXT_DATA = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/;

/** The posts X's timeline embed of an account was drawn from, newest first. */
export function timelineRows(html: string | null): Row[] {
  const entries = at(json(html === null ? null : NEXT_DATA.exec(html)?.[1] ?? null), "props", "pageProps", "timeline", "entries");
  return Array.isArray(entries) ? entries.map((entry) => at(entry, "content", "tweet")).filter(isRow) : [];
}

const sameHandle = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();

type PostReader = (ref: XPostRef, get: XGet, readAt: number) => Promise<XPost | null>;

const POST_READERS: PostReader[] = [
  async ({ id, handle }, get, readAt) => {
    if (!handle) return null;
    const row = timelineRows(await get(`${TIMELINE_URL}/${handle}`, "html")).find((one) => one.id_str === id);
    return row ? shownPost(row, readAt, handle) : null;
  },
  async ({ id }, get, readAt) => {
    const body = json(await get(`${SYNDICATION_URL}?id=${id}&token=${syndicationToken(id)}&lang=en`, "json"));
    return at(body, "__typename") === "TweetTombstone" ? null : shownPost(body, readAt);
  },
  async ({ id, handle }, get, readAt) => {
    const answers = embeddedAnswers(await get(`https://x.com/${handle ?? "i"}/status/${id}`, "html") ?? "");
    const found = answers.map((answer) => shownPost(at(answer, "data", "tweet_result_by_rest_id", "result"), readAt, handle)).find((post) => post !== null);
    return found ?? null;
  },
  async ({ id, handle }, get) => {
    const body = json(await get(`${OEMBED_URL}?url=${encodeURIComponent(`https://twitter.com/${handle ?? "i"}/status/${id}`)}&omit_script=1&dnt=true`, "json"));
    const author = firstText(at(body, "author_url"))?.match(/^https:\/\/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})$/)?.[1];
    const html = at(body, "html");
    if (!author || typeof html !== "string") return null;
    const { text, day } = readEmbed(html);
    return withoutUndefined({
      url: `https://x.com/${author}/status/${id}`,
      author: { handle: author, name: firstText(at(body, "author_name")) ?? author },
      text: text.replace(/\s*pic\.(?:twitter|x)\.com\/\w+$/, ""),
      postedOn: day?.slice(0, 10),
    });
  },
];

export async function readShownPost(ref: XPostRef, get: XGet, readAt: number): Promise<XPost | null> {
  for (const read of POST_READERS) {
    const post = await read(ref, get, readAt);
    if (post) return post;
  }
  return null;
}

export async function readShownProfile(handle: string, get: XGet, readAt: number): Promise<XProfile | null> {
  const author = timelineRows(await get(`${TIMELINE_URL}/${handle}`, "html")).map((row) => row.user).find((user) => sameHandle(at(user, "screen_name"), handle));
  const fromTimeline = shownProfile(author, readAt);
  if (fromTimeline) return fromTimeline;
  const answers = embeddedAnswers(await get(`https://x.com/${handle}`, "html") ?? "");
  return answers.map((answer) => shownProfile(at(answer, "data", "user_result_by_screen_name", "result"), readAt)).filter((profile) => profile !== null).at(-1) ?? null;
}
