import type { Source } from "../../../packages/shared/cards/card.ts";
import { withoutUndefined } from "../../../packages/shared/cards/read.ts";
import { MAX_X_PHOTOS, type XLinkBox, type XPerson, type XPhoto, type XPost, type XProfile, type XQuotedPost, type XVerified } from "../../../packages/shared/cards/x.ts";
import { at, firstCount, firstText, isRow, postRow, toPost, type XPostRef } from "../x-research.ts";
import { toProfile } from "./graphql.ts";
import { htmlText } from "./http.ts";
import { OEMBED_URL, readEmbed } from "./oembed.ts";
import { SYNDICATION_URL, syndicationToken } from "./syndication.ts";
import { embeddedAnswers } from "./xpage.ts";

type Row = Record<string, unknown>;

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

function shownPost(raw: unknown, readAt: number, knownHandle?: string): XPost | null {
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

function shownProfile(user: unknown, readAt: number): XProfile | null {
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

function timelineRows(html: string | null): Row[] {
  const entries = at(json(html === null ? null : NEXT_DATA.exec(html)?.[1] ?? null), "props", "pageProps", "timeline", "entries");
  return Array.isArray(entries) ? entries.map((entry) => at(entry, "content", "tweet")).filter(isRow) : [];
}

const sameHandle = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();

type PostReader = (ref: XPostRef, get: XGet, readAt: number) => Promise<XPost | null>;

const postFromTimeline: PostReader = async ({ id, handle }, get, readAt) => {
  if (!handle) return null;
  const row = timelineRows(await get(`${TIMELINE_URL}/${handle}`, "html")).find((one) => one.id_str === id);
  return row ? shownPost(row, readAt, handle) : null;
};

const postFromEmbedService: PostReader = async ({ id }, get, readAt) => {
  return shownPost(json(await get(`${SYNDICATION_URL}?id=${id}&token=${syndicationToken(id)}&lang=en`, "json")), readAt);
};

const postFromPage: PostReader = async ({ id, handle }, get, readAt) => {
  const answers = embeddedAnswers(await get(`https://x.com/${handle ?? "i"}/status/${id}`, "html") ?? "");
  const found = answers.map((answer) => shownPost(at(answer, "data", "tweet_result_by_rest_id", "result"), readAt, handle)).find((post) => post !== null);
  return found ?? null;
};

const postFromOembed: PostReader = async ({ id, handle }, get) => {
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
};

/** api.fxtwitter.com is FxEmbed's public mirror of X, run by volunteers: {user} for an account, {tweet} for a post,
 * times in seconds, a 404 or a 5xx on its bad days (seen December 2026). Whatever it gives that is not the account
 * or post asked for counts as nothing. */
export const MIRROR_URL = "https://api.fxtwitter.com";
const MIRROR_PAGE = "https://fxtwitter.com";
const VIEWS_WITHIN_MS = 2_500;
const A_CARD_MAY_TAKE_MS = 8_000;

const onMirror = (path: string, readAt: number): Source => ({ name: "FxTwitter", url: `${MIRROR_PAGE}/${path}`, readAt });

function mirrorVerifiedOf(user: Row): XVerified | undefined {
  const type = firstText(at(user, "verification", "type"))?.toLowerCase();
  if (type === "government") return "government";
  if (type === "organization" || type === "business") return "business";
  return at(user, "verification", "verified") === true ? "blue" : undefined;
}

function mirrorPersonOf(user: unknown): XPerson | undefined {
  if (!isRow(user) || user.protected === true) return undefined;
  const handle = firstText(user.screen_name);
  if (!handle || !/^\w{1,15}$/.test(handle)) return undefined;
  return withoutUndefined({ handle, name: firstText(user.name) ?? handle, face: picture(user.avatar_url)?.replace(/_normal(\.\w+)$/, "_200x200$1"), verified: mirrorVerifiedOf(user) });
}

function mirrorPhotosOf(tweet: Row): XPhoto[] | undefined {
  const listed = at(tweet, "media", "photos");
  const photos = (Array.isArray(listed) ? listed : []).flatMap((photo) => {
    const url = picture(at(photo, "url"));
    return url ? [withoutUndefined({ url, alt: firstText(at(photo, "altText")) })] : [];
  });
  return photos.length ? photos.slice(0, MAX_X_PHOTOS) : undefined;
}

function mirrorShownOf(tweet: unknown): XQuotedPost | undefined {
  if (!isRow(tweet)) return undefined;
  const author = mirrorPersonOf(tweet.author);
  const id = firstText(tweet.id);
  if (!author || !id || !/^\d+$/.test(id) || typeof tweet.text !== "string") return undefined;
  const seconds = firstCount(tweet.created_timestamp);
  return withoutUndefined({ url: `https://x.com/${author.handle}/status/${id}`, author, text: tweet.text, postedAt: seconds === undefined ? undefined : seconds * 1000, photos: mirrorPhotosOf(tweet) });
}

async function mirrorPost({ id, handle }: XPostRef, get: XGet): Promise<Row | undefined> {
  const tweet = at(json(await get(`${MIRROR_URL}/${handle ?? "i"}/status/${id}`, "json")), "tweet");
  if (!isRow(tweet) || tweet.id !== id) return undefined;
  return handle === undefined || sameHandle(at(tweet, "author", "screen_name"), handle) ? tweet : undefined;
}

const postFromMirror: PostReader = async (ref, get, readAt) => {
  const tweet = await mirrorPost(ref, get);
  const shown = mirrorShownOf(tweet);
  if (!tweet || !shown) return null;
  const counts = withoutUndefined({ replies: firstCount(tweet.replies), reposts: firstCount(tweet.retweets), likes: firstCount(tweet.likes), views: firstCount(tweet.views) });
  return withoutUndefined({
    ...shown,
    quoted: mirrorShownOf(tweet.quote),
    counts: Object.keys(counts).length ? { ...counts, source: onMirror(`${shown.author.handle}/status/${ref.id}`, readAt) } : undefined,
  });
};

/** The post as X gave it, with the mirror's view count when the mirror answers in what is left of the time a card may take. */
async function fillViewsFromMirror(post: XPost, id: string, get: XGet, readAt: number, spentMs: number): Promise<XPost> {
  const withinMs = Math.min(VIEWS_WITHIN_MS, A_CARD_MAY_TAKE_MS - spentMs);
  if (withinMs <= 0) return post;
  let giveUp: NodeJS.Timeout | undefined;
  const tooLate = new Promise<undefined>((resolve) => { giveUp = setTimeout(resolve, withinMs); });
  const tweet = await Promise.race([mirrorPost({ id, handle: post.author.handle }, get).catch(() => undefined), tooLate]).finally(() => clearTimeout(giveUp));
  const views = tweet && firstCount(tweet.views);
  if (views === undefined) return post;
  const mirror = onMirror(`${post.author.handle}/status/${id}`, readAt);
  return { ...post, counts: post.counts ? { ...post.counts, views, viewsSource: mirror } : { views, source: mirror } };
}

async function profileFromMirror(handle: string, get: XGet, readAt: number): Promise<XProfile | null> {
  const user = at(json(await get(`${MIRROR_URL}/${handle}`, "json")), "user");
  const person = mirrorPersonOf(user);
  if (!isRow(user) || !person || !sameHandle(person.handle, handle)) return null;
  const counts = withoutUndefined({ following: firstCount(user.following), followers: firstCount(user.followers) });
  return withoutUndefined({
    url: `https://x.com/${person.handle}`,
    person,
    banner: picture(user.banner_url),
    bio: firstText(user.description),
    place: firstText(user.location),
    joinedAt: timeOf(firstText(user.joined)),
    counts: Object.keys(counts).length ? { ...counts, source: onMirror(person.handle, readAt) } : undefined,
  });
}

const POST_READERS_WITH_COUNTS = [postFromTimeline, postFromEmbedService, postFromPage];

export async function readShownPost(ref: XPostRef, get: XGet, readAt: number): Promise<XPost | null> {
  const started = Date.now();
  for (const read of POST_READERS_WITH_COUNTS) {
    const post = await read(ref, get, readAt);
    if (post) return post.counts?.views === undefined ? fillViewsFromMirror(post, ref.id, get, readAt, Date.now() - started) : post;
  }
  return await postFromMirror(ref, get, readAt) ?? postFromOembed(ref, get, readAt);
}

export async function readShownProfile(handle: string, get: XGet, readAt: number): Promise<XProfile | null> {
  const author = timelineRows(await get(`${TIMELINE_URL}/${handle}`, "html")).map((row) => row.user).find((user) => sameHandle(at(user, "screen_name"), handle));
  const fromTimeline = shownProfile(author, readAt);
  if (fromTimeline) return fromTimeline;
  const answers = embeddedAnswers(await get(`https://x.com/${handle}`, "html") ?? "");
  const fromPage = answers.map((answer) => shownProfile(at(answer, "data", "user_result_by_screen_name", "result"), readAt)).filter((profile) => profile !== null).at(-1);
  return fromPage ?? profileFromMirror(handle, get, readAt);
}
