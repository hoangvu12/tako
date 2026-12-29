import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";

import { createFxTwitterProvider } from "./fxtwitter.ts";
import { createNitterProvider } from "./nitter.ts";
import { createOembedProvider, readEmbed } from "./oembed.ts";
import { createSyndicationProvider } from "./syndication.ts";
import { XSkip, type XCall } from "./types.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");
const POST_ID = "2123899406550528422";
const call: XCall = { botId: "bot-1", credential: null };

function fakeFetch(routes: Array<[string, number, string]>) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    const hit = routes.find(([prefix]) => url.startsWith(prefix));
    return new Response(hit ? hit[2] : "", { status: hit ? hit[1] : 404 });
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe("syndication", () => {
  it("reads a post with its counts, author and quoted post", async () => {
    const fetcher = fakeFetch([["https://cdn.syndication.twimg.com/tweet-result", 200, fixture("syndication-openai.json")]]);
    const { post } = await createSyndicationProvider({ fetcher }).post!({ id: POST_ID, replies: false }, call);
    expect(post).toMatchObject({ id: POST_ID, author: "@OpenAI", authorName: "OpenAI", url: `https://x.com/OpenAI/status/${POST_ID}`, createdAt: "2026-11-20T22:00:53.000Z", likes: 1425, replies: 97 });
    expect(post.text).toContain("neurodegenerative");
    expect(post.quoted?.url).toBe("https://x.com/OpenAI/status/2112899854569762936");
    expect(String(fetcher.mock.calls[0]![0])).toContain("token=55cfd3i23v");
  });

  it("says not found for a missing post or a tombstone, and fails on an outage", async () => {
    const missing = createSyndicationProvider({ fetcher: fakeFetch([]) });
    await expect(missing.post!({ id: "1", replies: false }, call)).rejects.toMatchObject({ code: "not_found" });
    const tomb = createSyndicationProvider({ fetcher: fakeFetch([["https://cdn", 200, JSON.stringify({ __typename: "TweetTombstone" })]]) });
    await expect(tomb.post!({ id: "1", replies: false }, call)).rejects.toMatchObject({ code: "not_found" });
    const down = createSyndicationProvider({ fetcher: fakeFetch([["https://cdn", 503, "busy"]]) });
    await expect(down.post!({ id: "1", replies: false }, call)).rejects.toMatchObject({ code: "unavailable" });
    const limited = createSyndicationProvider({ fetcher: fakeFetch([["https://cdn", 429, ""]]) });
    await expect(limited.post!({ id: "1", replies: false }, call)).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("leaves replies to routes that can read them", async () => {
    await expect(createSyndicationProvider({ fetcher: fakeFetch([]) }).post!({ id: "1", replies: true }, call)).rejects.toBeInstanceOf(XSkip);
  });
});

describe("oEmbed", () => {
  it("reads the author, text and day from the embed", async () => {
    const fetcher = fakeFetch([["https://publish.x.com/oembed", 200, fixture("oembed-openai.json")]]);
    const { post } = await createOembedProvider({ fetcher }).post!({ id: POST_ID, replies: false }, call);
    expect(post).toMatchObject({ id: POST_ID, author: "@OpenAI", authorName: "OpenAI", url: `https://x.com/OpenAI/status/${POST_ID}` });
    expect(post.text).toMatch(/^How AI is helping scientists/);
    expect(post.text).toContain("@perturbai_tx");
    expect(post.createdAt?.slice(0, 10)).toBe("2026-11-20");
    expect(post.likes).toBeUndefined();
  });

  it("decodes entities and finds the date link", () => {
    expect(readEmbed('<blockquote><p lang="en">a &amp; b&#39;s &mdash; <a href="x">#c</a></p>&mdash; Milo (@milo) <a href="https://x.com/milo/status/1">March 3, 2026</a></blockquote>'))
      .toEqual({ text: "a & b's — #c", day: "2026-03-03T00:00:00.000Z" });
  });

  it("says not found on a 404", async () => {
    await expect(createOembedProvider({ fetcher: fakeFetch([]) }).post!({ id: "1", replies: false }, call)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("FxTwitter's mirror", () => {
  const COVE = { screen_name: "QuietCove", name: "Quiet Cove", description: "A small harbour.", location: "North Shore", joined: "Thu May 12 09:00:00 +0000 2016", followers: 1204, following: 88, verification: { verified: true }, website: { url: "https://quietcove.example" } };
  const status = { id: "2136000000000000009", text: "Harbour lights are on.", author: COVE, created_at: "Fri Dec 25 19:40:00 +0000 2026", replies: 2, reposts: 5, likes: 40, views: 9100, replying_to: null,
    quote: { id: "2135000000000000001", text: "Same quay now.", author: { screen_name: "slowrail" } } };
  const reply = { id: "2136000000000000010", text: "Lovely.", author: { screen_name: "saltpaper", name: "Salt Paper" }, likes: 1, replying_to: { screen_name: "QuietCove", status: status.id } };
  const mirror = (path: string, code: number, body: unknown) => createFxTwitterProvider({ fetcher: fakeFetch([[`https://api.fxtwitter.com/${path}`, code, typeof body === "string" ? body : JSON.stringify(body)]]) });
  const ask = { id: status.id, handle: "quietcove" };

  it("reads a post with some of its replies, and says it comes from a mirror", async () => {
    const read = await mirror(`2/conversation/${status.id}`, 200, { code: 200, status, replies: [reply], cursor: { bottom: "next" } }).post!({ ...ask, replies: true }, call);
    expect(read.post).toMatchObject({ author: "@QuietCove", url: `https://x.com/QuietCove/status/${status.id}`, createdAt: "2026-12-25T19:40:00.000Z", likes: 40, reposts: 5, views: 9100, isReply: false, quoted: { author: "@slowrail", text: "Same quay now." } });
    expect(read.replies).toEqual([expect.objectContaining({ author: "@saltpaper", text: "Lovely.", isReply: true })]);
    expect(read).toMatchObject({ moreReplies: true, note: expect.stringContaining("not from X itself") });
  });

  it("gives the post without replies when it leaves out replies the post has, and none for a post that has none", async () => {
    const path = `2/conversation/${status.id}`;
    const alone = await mirror(path, 200, { status, replies: [] }).post!({ ...ask, replies: true }, call);
    expect(alone.post.text).toBe("Harbour lights are on.");
    expect(alone.replies).toBeUndefined();
    expect(await mirror(path, 200, { status: { ...status, replies: 0 }, replies: null }).post!({ ...ask, replies: true }, call)).toMatchObject({ replies: [], moreReplies: false });
  });

  it("reads a post alone, never another post or another author's", async () => {
    const path = `quietcove/status/${status.id}`;
    expect((await mirror(path, 200, { tweet: { ...status, reposts: undefined, retweets: 5 } }).post!({ ...ask, replies: false }, call)).post).toMatchObject({ text: "Harbour lights are on.", reposts: 5 });
    for (const tweet of [{ ...status, id: "7" }, { ...status, author: { screen_name: "someoneelse" } }]) {
      await expect(mirror(path, 200, { tweet }).post!({ ...ask, replies: false }, call)).rejects.toMatchObject({ code: "unavailable" });
    }
  });

  it("reads an account's own posts newest first, tells a watch what is new, and leaves replies to other routes", async () => {
    const older = { ...status, id: "2136000000000000004", text: "Fog until noon." };
    const repost = { ...status, id: "2136000000000000006", author: { screen_name: "slowrail" } };
    const reading = mirror("2/profile/quietcove/statuses", 200, { results: [status, repost, { ...reply, id: "2136000000000000005", author: COVE }, older], cursor: { bottom: "next" } });
    const input = { handle: "quietcove", limit: 20, includeReplies: false };
    expect(await reading.userPosts!(input, call)).toMatchObject({ newestId: status.id, more: true, note: expect.stringContaining("mirror"), posts: [{ text: "Harbour lights are on.", reposts: 5 }, { text: "Fog until noon." }] });
    expect(await reading.userPosts!({ ...input, sinceId: older.id }, call)).toMatchObject({ more: false, posts: [{ id: status.id }] });
    await expect(reading.userPosts!({ ...input, includeReplies: true }, call)).rejects.toBeInstanceOf(XSkip);
    await expect(mirror("2/profile/quietcove/statuses", 200, { results: [] }).userPosts!(input, call)).rejects.toMatchObject({ code: "unavailable" });
  });

  it("reads an account", async () => {
    expect(await mirror("quietcove", 200, { user: COVE }).profile!("quietcove", call)).toMatchObject({ handle: "@QuietCove", name: "Quiet Cove", bio: "A small harbour.", followers: 1204, following: 88, verified: true, website: "https://quietcove.example", createdAt: "2016-05-12T09:00:00.000Z", note: expect.stringContaining("mirror") });
  });

  it("says not found on a 404, and fails on an outage or a page that is no answer", async () => {
    await expect(mirror("quietcove", 404, {}).profile!("quietcove", call)).rejects.toMatchObject({ code: "not_found", message: expect.stringContaining("sometimes misses one") });
    await expect(mirror("quietcove", 500, {}).profile!("quietcove", call)).rejects.toMatchObject({ code: "unavailable" });
    await expect(mirror("quietcove", 200, "<html>busy</html>").profile!("quietcove", call)).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("Nitter's mirror", () => {
  const FERRY = fixture("nitter-ferry.html");
  const NOTHING = '<div class="timeline"><h2 class="timeline-none">No items found</h2></div>';
  const nitter = (path: string, status: number, body: string) => createNitterProvider({ busyWaitMs: 0, fetcher: fakeFetch([[`https://xcopy.uk${path}`, status, body]]) });
  const search = { sort: "latest" as const, limit: 20 };
  const posts = { handle: "HarrowBayFerry", limit: 20, includeReplies: false };

  it("finds posts by words with their counts, full links and quoted post, and says it comes from a mirror", async () => {
    const list = await nitter("/search?f=tweets&q=high%20tide", 200, FERRY).search!({ ...search, query: "high tide" }, call);
    expect(list).toMatchObject({ newestId: "2136000000000000009", more: true, note: expect.stringContaining("not from X itself") });
    expect(list.posts).toHaveLength(5);
    expect(list.posts.find((post) => post.id === "2136000000000000009")).toEqual({
      id: "2136000000000000009", url: "https://x.com/harrowbayferry/status/2136000000000000009", author: "@harrowbayferry", authorName: "Harrow Bay Ferry", createdAt: "2026-12-25T19:40:00.000Z",
      text: "High tide at 9 & the café stays open.\n\nTimes: https://harrowbay.example/winter/evening-times with @slowrail",
      replies: 18, reposts: 1042, likes: 2512, views: 1009025, quotes: undefined, isReply: false,
      quoted: { url: "https://x.com/slowrail/status/2135000000000000001", author: "@slowrail", text: "The night boat waits for the train." },
    });
  });

  it("searches an account's posts on its own page, and names an operator it had to leave out", async () => {
    const list = await nitter("/harrowbayferry/search?f=tweets&q=tide%20OR%20%22late%20boat%22", 200, FERRY).search!({ ...search, query: 'from:@harrowbayferry tide OR "late boat" lang:en' }, call);
    expect(list.posts.length).toBeGreaterThan(0);
    expect(list.note).toContain("cannot use lang:en,");
    expect(list.note).not.toContain("from:");
    const alone = await nitter("/harrowbayferry", 200, FERRY).search!({ ...search, query: "from:harrowbayferry" }, call);
    expect(new Set([...list.posts, ...alone.posts].map((post) => post.author))).toEqual(new Set(["@harrowbayferry"]));
  });

  it.each([
    ["since:2026-12-25", ["9", "8", "7", "6"]], ["until:2026-12-25", ["1"]], ["min_faves:100", ["9"]], ["min_retweets:3 min_replies:2", ["9"]], ["-filter:replies", ["9", "8", "6", "1"]], ["filter:replies", ["7"]],
  ])("keeps %s out of what it asks and applies it to the posts", async (filter, kept) => {
    const list = await nitter("/search?f=tweets&q=tide", 200, FERRY).search!({ ...search, query: `tide ${filter}` }, call);
    expect(list.posts.map((post) => post.id.slice(-1))).toEqual(kept);
    expect(list.note).not.toContain("cannot use");
  });

  it("says from when its newest post is, and that finding none proves nothing", async () => {
    expect((await nitter("/search", 200, FERRY).search!({ ...search, query: "tide" }, call)).note).toContain("from 2026-12-25 19:40 UTC");
    for (const [page, query] of [[NOTHING, "tide"], [FERRY, "tide min_faves:9000"]] as const) {
      expect(await nitter("/search", 200, page).search!({ ...search, query }, call)).toMatchObject({ posts: [], note: expect.stringContaining("does not mean that nobody posted") });
    }
  });

  it("says its search is behind, and leaves a watch by words to other routes, but watches an account", async () => {
    const reading = nitter("/", 200, FERRY);
    expect((await reading.search!({ ...search, query: "tide" }, call)).note).toContain("hours or days behind");
    await expect(reading.search!({ ...search, query: "tide", sinceId: "2136000000000000006" }, call)).rejects.toBeInstanceOf(XSkip);
    expect(await reading.search!({ ...search, query: "from:harrowbayferry", sinceId: "2136000000000000008" }, call)).toMatchObject({ newestId: "2136000000000000009", more: false });
  });

  it("leaves a query of nothing but operators it cannot use to other routes", async () => {
    await expect(nitter("/", 200, FERRY).search!({ ...search, query: "min_faves:100 lang:en" }, call)).rejects.toBeInstanceOf(XSkip);
  });

  it("gives an account's own posts, without reposts, and its replies only when asked", async () => {
    const own = await nitter("/HarrowBayFerry", 200, FERRY).userPosts!(posts, call);
    expect(own.posts.map((post) => post.id)).toEqual(["2136000000000000009", "2136000000000000006", "2136000000000000001"]);
    const all = await nitter("/HarrowBayFerry/with_replies", 200, FERRY).userPosts!({ ...posts, includeReplies: true }, call);
    expect(all.posts.map((post) => post.id)).toContain("2136000000000000007");
  });

  it("tells a watch whether the page reaches back to the post it last saw, whatever is pinned", async () => {
    const reading = nitter("/HarrowBayFerry", 200, FERRY);
    expect(await reading.userPosts!({ ...posts, sinceId: "2136000000000000006" }, call)).toMatchObject({ newestId: "2136000000000000009", more: false, posts: [{ id: "2136000000000000009" }] });
    expect(await reading.userPosts!({ ...posts, sinceId: "2136000000000000002" }, call)).toMatchObject({ more: true, note: expect.stringContaining("more new posts than fit") });
  });

  it("asks once more when it is busy", async () => {
    const answers = [new Response("No session is available", { status: 503 }), new Response(FERRY)];
    const list = await createNitterProvider({ busyWaitMs: 0, fetcher: async () => answers.shift()! }).search!({ ...search, query: "tide" }, call);
    expect(list.posts).toHaveLength(5);
  });

  it("answers empty only when it says it found nothing; a page it cannot read is an outage", async () => {
    expect((await nitter("/search", 200, NOTHING).search!({ ...search, query: "tide" }, call)).posts).toEqual([]);
    for (const [status, page] of [[200, '<div class="timeline"></div>'], [200, "<html>Checking your browser</html>"], [503, "busy"]] as const) {
      await expect(nitter("/search", status, page).search!({ ...search, query: "tide" }, call)).rejects.toMatchObject({ code: "unavailable" });
    }
    await expect(nitter("/HarrowBayFerry", 404, "").userPosts!(posts, call)).rejects.toMatchObject({ code: "not_found" });
  });
});
