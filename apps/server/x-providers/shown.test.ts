import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { MIRROR_URL, readShownPost, readShownProfile, TIMELINE_URL, type XGet } from "./shown.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");
const READ_AT = Date.UTC(2026, 11, 25, 19, 40);
const BOATS = { id: "2136000000000000001", handle: "harrowbayferry" };

function answering(routes: Record<string, string>) {
  const asked: string[] = [];
  const get: XGet = async (url) => {
    asked.push(url);
    return Object.entries(routes).find(([prefix]) => url.toLowerCase().startsWith(prefix.toLowerCase()))?.[1] ?? null;
  };
  return { get, asked };
}

const timeline = { [`${TIMELINE_URL}/harrowbayferry`]: fixture("shown-timeline-ferry.html") };

const COVE = { screen_name: "QuietCove", name: "Quiet Cove", description: "A small harbour.", location: "North Shore", joined: "Thu May 12 09:00:00 +0000 2016", followers: 1204, following: 88, protected: false,
  avatar_url: "https://pbs.twimg.com/profile_images/7003/cove_normal.jpg", banner_url: "https://pbs.twimg.com/profile_banners/7003/1700000000", verification: { verified: true, type: "organization" } };
const mirrored = (answer: unknown) => JSON.stringify({ code: 200, message: "OK", ...(answer as object) });
const coveAccount = (user: object = COVE) => ({ [`${MIRROR_URL}/quietcove`]: mirrored({ user }) });
const COVE_POST = { id: "2136000000000000009", text: "Harbour lights are on.", author: { ...COVE, avatar_url: "https://pbs.twimg.com/profile_images/7003/cove_200x200.jpg" }, created_timestamp: 1798227600,
  replies: 3, retweets: 5, likes: 40, views: 9100, media: { photos: [{ url: "https://pbs.twimg.com/media/lights.jpg", altText: "Lamps along a quay" }] },
  quote: { id: "2135000000000000001", text: "Same quay now.", author: { screen_name: "slowrail", name: "Slow Rail" }, created_timestamp: 1798141200 } };
const covePost = (tweet: object = COVE_POST) => ({ [`${MIRROR_URL}/quietcove/status/2136000000000000009`]: mirrored({ tweet }) });
const COVE_REF = { id: "2136000000000000009", handle: "quietcove" };
const boatsOnMirror = (views: unknown) => ({ [`${MIRROR_URL}/harrowbayferry/status/${BOATS.id}`]: mirrored({ tweet: { id: BOATS.id, author: { screen_name: "harrowbayferry" }, likes: 1, views } }) });

afterEach(() => { vi.useRealTimers(); });

describe("a post as its card shows it", () => {
  it("reads the face, the photos, the quoted post and the counts from the author's timeline", async () => {
    const post = await readShownPost(BOATS, answering(timeline).get, READ_AT);
    expect(post).toEqual({
      url: "https://x.com/harrowbayferry/status/2136000000000000001",
      author: { handle: "harrowbayferry", name: "Harrow Bay Ferry", face: "https://pbs.twimg.com/profile_images/7001/ferry_200x200.jpg", verified: "business" },
      text: "Evening boats are back from Friday & the café stays open.\n\nTimes: https://harrowbay.example/times",
      postedAt: Date.UTC(2026, 11, 25, 16, 40),
      photos: [
        { url: "https://pbs.twimg.com/media/sunset.jpg", alt: "A ferry at sunset" },
        { url: "https://pbs.twimg.com/media/dawn.jpg" },
        { url: "https://pbs.twimg.com/media/noon.jpg" },
        { url: "https://pbs.twimg.com/media/night.jpg" },
      ],
      quoted: {
        url: "https://x.com/slowrail/status/2135000000000000001",
        author: { handle: "slowrail", name: "Slow Rail", face: "https://pbs.twimg.com/profile_images/7002/rail_200x200.png", verified: "blue" },
        text: "The night boat and the night train now meet on the same quay.",
        postedAt: Date.UTC(2026, 11, 24, 17, 10),
        photos: [{ url: "https://pbs.twimg.com/media/quay.jpg" }],
      },
      counts: { replies: 18, reposts: 42, likes: 512, source: { name: "X", url: "https://x.com/harrowbayferry/status/2136000000000000001", readAt: READ_AT } },
    });
  });

  it("reads a link box from the single-post service when the timeline does not hold the post", async () => {
    const { get, asked } = answering({ ...timeline, "https://cdn.syndication.twimg.com/tweet-result?id=2136000000000000002": fixture("shown-post-timetable.json") });
    const post = await readShownPost({ id: "2136000000000000002", handle: "harrowbayferry" }, get, READ_AT);
    expect(post).toMatchObject({
      text: "New evening timetable:",
      author: { handle: "harrowbayferry", verified: "blue" },
      linkBox: { url: "https://harrowbay.example/timetable", site: "harrowbay.example", title: "Evening timetable, from Friday", picture: "https://pbs.twimg.com/card_img/7001/timetable?format=jpg&name=800x419" },
      counts: { replies: 2, likes: 7 },
    });
    expect(post?.counts).not.toHaveProperty("reposts");
    expect(post?.counts).not.toHaveProperty("views");
    expect(asked.slice(2)).toEqual([`${MIRROR_URL}/harrowbayferry/status/2136000000000000002`]);
  });

  it("reads the face and the business mark from x.com's own page", async () => {
    const post = await readShownPost({ id: "2123899406550528422", handle: "OpenAI" }, answering({ "https://x.com/OpenAI/status/2123899406550528422": fixture("xpage-post-openai.html") }).get, READ_AT);
    expect(post).toMatchObject({
      author: { handle: "OpenAI", name: "OpenAI", face: "https://pbs.twimg.com/profile_images/1885410181409820672/ztsaR0JW_200x200.jpg", verified: "business" },
      photos: [{ url: "https://pbs.twimg.com/amplify_video_thumb/2123880054291849216/img/aLZah57nemFFg1mp.jpg" }],
      quoted: { url: "https://x.com/OpenAI/status/2112899854569762936", author: { handle: "OpenAI" } },
    });
  });

  it("falls back to the author, the text and the day when only the embed endpoint answers", async () => {
    const post = await readShownPost({ id: "2136000000000000003", handle: "saltpaper" }, answering({ "https://publish.x.com/oembed": fixture("shown-oembed-saltpaper.json") }).get, READ_AT);
    expect(post).toEqual({
      url: "https://x.com/saltpaper/status/2136000000000000003",
      author: { handle: "saltpaper", name: "Salt Paper" },
      text: "Tide clocks back in stock.\n\nPrinted by @harrowbayferry's old press.",
      postedOn: "2026-12-24",
    });
  });

  it("adds the mirror's view count to a post X gave without one, keeps every other field X's, and says where the views were read", async () => {
    const { get, asked } = answering({ ...timeline, ...boatsOnMirror(20_400) });
    const post = await readShownPost(BOATS, get, READ_AT);
    expect(post).toMatchObject({ author: { name: "Harrow Bay Ferry", verified: "business" }, text: expect.stringContaining("Evening boats are back") });
    expect(post?.counts).toEqual({
      replies: 18, reposts: 42, likes: 512, views: 20_400,
      source: { name: "X", url: "https://x.com/harrowbayferry/status/2136000000000000001", readAt: READ_AT },
      viewsSource: { name: "FxTwitter", url: "https://fxtwitter.com/harrowbayferry/status/2136000000000000001", readAt: READ_AT },
    });
    expect(asked).toEqual([`${TIMELINE_URL}/harrowbayferry`, `${MIRROR_URL}/harrowbayferry/status/2136000000000000001`]);
  });

  it("shows X's post without views when the mirror is away, gives no view count, or answers for another post", async () => {
    const withoutViews = { replies: 18, reposts: 42, likes: 512, source: { name: "X", url: "https://x.com/harrowbayferry/status/2136000000000000001", readAt: READ_AT } };
    const otherPost = { [`${MIRROR_URL}/harrowbayferry/status/${BOATS.id}`]: mirrored({ tweet: { id: "7", author: { screen_name: "harrowbayferry" }, views: 5 } }) };
    for (const mirror of [{}, boatsOnMirror(null), otherPost, { [`${MIRROR_URL}/harrowbayferry/status/${BOATS.id}`]: "<html>busy</html>" }]) {
      expect((await readShownPost(BOATS, answering({ ...timeline, ...mirror }).get, READ_AT))?.counts).toEqual(withoutViews);
    }
  });

  it("stops waiting for a slow mirror and shows X's post without views", async () => {
    vi.useFakeTimers();
    const { get } = answering(timeline);
    const neverAnswers: XGet = (url, accept) => url.startsWith(MIRROR_URL) ? new Promise(() => {}) : get(url, accept);
    const reading = readShownPost(BOATS, neverAnswers, READ_AT);
    await vi.advanceTimersByTimeAsync(2_500);
    const post = await reading;
    expect(post?.counts).toMatchObject({ likes: 512 });
    expect(post?.counts).not.toHaveProperty("views");
  });

  it("reads a post from the mirror when X's own sources give none, before the text-only embed answer", async () => {
    const { get, asked } = answering({ ...covePost(), "https://publish.x.com/oembed": fixture("shown-oembed-saltpaper.json") });
    expect(await readShownPost(COVE_REF, get, READ_AT)).toEqual({
      url: "https://x.com/QuietCove/status/2136000000000000009",
      author: { handle: "QuietCove", name: "Quiet Cove", face: "https://pbs.twimg.com/profile_images/7003/cove_200x200.jpg", verified: "business" },
      text: "Harbour lights are on.",
      postedAt: Date.UTC(2026, 11, 25, 19, 40),
      photos: [{ url: "https://pbs.twimg.com/media/lights.jpg", alt: "Lamps along a quay" }],
      quoted: { url: "https://x.com/slowrail/status/2135000000000000001", author: { handle: "slowrail", name: "Slow Rail" }, text: "Same quay now.", postedAt: Date.UTC(2026, 11, 24, 19, 40) },
      counts: { replies: 3, reposts: 5, likes: 40, views: 9100, source: { name: "FxTwitter", url: "https://fxtwitter.com/QuietCove/status/2136000000000000009", readAt: READ_AT } },
    });
    expect(asked.some((url) => url.startsWith("https://publish.x.com"))).toBe(false);
  });

  it("takes the text-only embed answer when the mirror answers for another post, another author or a protected one", async () => {
    const embed = { "https://publish.x.com/oembed": fixture("shown-oembed-saltpaper.json") };
    const wrong = [{ ...COVE_POST, id: "7" }, { ...COVE_POST, author: { ...COVE, screen_name: "someoneelse" } }, { ...COVE_POST, author: { ...COVE, protected: true } }];
    for (const tweet of wrong) {
      expect(await readShownPost(COVE_REF, answering({ ...covePost(tweet), ...embed }).get, READ_AT)).toMatchObject({ author: { handle: "saltpaper" }, postedOn: "2026-12-24" });
    }
  });

  it("finds nothing when no source answers, or the post is a tombstone", async () => {
    expect(await readShownPost(BOATS, answering({}).get, READ_AT)).toBeNull();
    expect(await readShownPost({ id: "5" }, answering({ "https://cdn.syndication.twimg.com": JSON.stringify({ __typename: "TweetTombstone" }) }).get, READ_AT)).toBeNull();
    expect(await readShownPost({ id: "5" }, answering({ "https://x.com/i/status/5": "<html>JavaScript is not available.</html>", "https://publish.x.com/oembed": "not json" }).get, READ_AT)).toBeNull();
  });
});

describe("an account as its card shows it", () => {
  it("reads the banner, the face, the bio with its full link and the counts from the timeline", async () => {
    expect(await readShownProfile("HarrowBayFerry", answering(timeline).get, READ_AT)).toEqual({
      url: "https://x.com/harrowbayferry",
      person: { handle: "harrowbayferry", name: "Harrow Bay Ferry", face: "https://pbs.twimg.com/profile_images/7001/ferry_200x200.jpg", verified: "business" },
      banner: "https://pbs.twimg.com/profile_banners/7001/1700000000",
      bio: "Boats, tides and timetables. https://harrowbay.example",
      place: "Harrow Bay",
      joinedAt: Date.UTC(2016, 4, 12, 9),
      counts: { following: 112, followers: 48200, source: { name: "X", url: "https://x.com/harrowbayferry", readAt: READ_AT } },
    });
  });

  it("reads it from x.com's own page when the timeline is empty", async () => {
    const profile = await readShownProfile("OpenAI", answering({ "https://x.com/OpenAI": fixture("xpage-profile-openai.html") }).get, READ_AT);
    expect(profile).toMatchObject({
      person: { handle: "OpenAI", name: "OpenAI", face: "https://pbs.twimg.com/profile_images/1885410181409820672/ztsaR0JW_200x200.jpg", verified: "business" },
      banner: "https://pbs.twimg.com/profile_banners/4398626122/1777662919",
      counts: { followers: 5556052, following: 4 },
    });
    expect(profile).not.toHaveProperty("place");
  });

  it("reads it from the mirror when X's timeline and page give nothing, and names the mirror as the source of the counts", async () => {
    const { get, asked } = answering(coveAccount());
    expect(await readShownProfile("quietcove", get, READ_AT)).toEqual({
      url: "https://x.com/QuietCove",
      person: { handle: "QuietCove", name: "Quiet Cove", face: "https://pbs.twimg.com/profile_images/7003/cove_200x200.jpg", verified: "business" },
      banner: "https://pbs.twimg.com/profile_banners/7003/1700000000",
      bio: "A small harbour.",
      place: "North Shore",
      joinedAt: Date.UTC(2016, 4, 12, 9),
      counts: { following: 88, followers: 1204, source: { name: "FxTwitter", url: "https://fxtwitter.com/QuietCove", readAt: READ_AT } },
    });
    expect(asked).toEqual([`${TIMELINE_URL}/quietcove`, "https://x.com/quietcove", `${MIRROR_URL}/quietcove`]);
  });

  it("does not ask the mirror for an account X answers for", async () => {
    const { get, asked } = answering(timeline);
    await readShownProfile("HarrowBayFerry", get, READ_AT);
    expect(asked).toEqual([`${TIMELINE_URL}/HarrowBayFerry`]);
  });

  it("finds nothing when the mirror answers for another account, a protected one, or with something that is not its answer", async () => {
    for (const answer of [coveAccount({ ...COVE, screen_name: "someoneelse" }), coveAccount({ ...COVE, protected: true }), { [`${MIRROR_URL}/quietcove`]: "<html>busy</html>" }, { [`${MIRROR_URL}/quietcove`]: mirrored({ code: 404, message: "User not found" }) }]) {
      expect(await readShownProfile("quietcove", answering(answer).get, READ_AT)).toBeNull();
    }
  });

  it("finds nothing when neither X nor the mirror answers", async () => {
    expect(await readShownProfile("nobody", answering({}).get, READ_AT)).toBeNull();
  });
});
