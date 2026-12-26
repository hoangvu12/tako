import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { readShownPost, readShownProfile, TIMELINE_URL, type XGet } from "./shown.ts";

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
    expect(asked).toHaveLength(2);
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

  it("finds nothing when neither answers", async () => {
    expect(await readShownProfile("nobody", answering({}).get, READ_AT)).toBeNull();
  });
});
