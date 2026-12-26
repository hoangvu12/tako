import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { CardRefusal } from "../../../packages/shared/cards/card.ts";
import { x } from "../../../packages/shared/cards/x.ts";
import { TIMELINE_URL, type XGet } from "../x-providers/shown.ts";
import { fillX } from "./x.ts";

const NOW = Date.UTC(2026, 11, 25, 19, 40);
const POST = "https://x.com/harrowbayferry/status/2136000000000000001";
const timeline = readFileSync(join(import.meta.dirname, "..", "x-providers", "fixtures", "shown-timeline-ferry.html"), "utf8");
const silent: XGet = async () => null;
const answering: XGet = async (url) => url.toLowerCase() === `${TIMELINE_URL}/harrowbayferry` ? timeline : null;
const never: XGet = async (url) => { throw new Error(`asked X for ${url}`); };

const show = async (fields: unknown, get: XGet) => fillX(x.parse(fields, NOW), get);
const refusal = (fields: unknown, get: XGet = silent) => show(fields, get).then(() => "shown", (error: unknown) => error instanceof CardRefusal ? error.message : Promise.reject(error));

describe("the x card", () => {
  it("shows a post X answers for, and says the same in plain text", async () => {
    const card = await show({ post: POST }, answering);
    expect(card).toMatchObject({ kind: "x", v: 1, sentAt: NOW, post: { url: POST, author: { handle: "harrowbayferry" }, counts: { likes: 512, source: { name: "X", url: POST, readAt: NOW } } } });
    expect(x.text(card)).toBe(`Harrow Bay Ferry (@harrowbayferry) on X:\nEvening boats are back from Friday & the café stays open.\n\nTimes: https://harrowbay.example/times\n18 replies, 42 reposts, 512 likes\n${POST}`);
  });

  it("shows an account X answers for", async () => {
    const card = await show({ profile: "@HarrowBayFerry" }, answering);
    expect(card).toMatchObject({ profile: { url: "https://x.com/harrowbayferry", bio: "Boats, tides and timetables. https://harrowbay.example", counts: { followers: 48200 } } });
    expect(x.text(card)).toBe("Harrow Bay Ferry (@harrowbayferry) on X, 48,200 followers\nBoats, tides and timetables. https://harrowbay.example\nhttps://x.com/harrowbayferry");
  });

  it("draws a post from what the bot read, with the page as the source of its counts, without asking X", async () => {
    const read = { name: "Harrow Bay Ferry", text: " Evening boats\r\nare   back. ", posted_at: "2026-12-25T16:40:00Z", likes: 512, photos: [{ url: "https://pbs.twimg.com/media/sunset.jpg", alt: "A ferry" }], face: "https://pbs.twimg.com/profile_images/7001/ferry.jpg" };
    expect(await show({ post: POST, read }, never)).toEqual({
      kind: "x", v: 1, sentAt: NOW,
      post: {
        url: POST,
        author: { handle: "harrowbayferry", name: "Harrow Bay Ferry", face: "https://pbs.twimg.com/profile_images/7001/ferry.jpg" },
        text: "Evening boats\nare back.",
        postedAt: Date.UTC(2026, 11, 25, 16, 40),
        photos: [{ url: "https://pbs.twimg.com/media/sunset.jpg", alt: "A ferry" }],
        counts: { likes: 512, source: { name: "x.com", url: POST, readAt: NOW } },
      },
    });
  });

  it("draws an account from what the bot read, counts carrying the source it names", async () => {
    const source = { name: "Harrow Bay Ferry on X", url: "https://x.com/harrowbayferry", read_at: "2026-12-25T19:00:00Z" };
    const card = await show({ profile: "harrowbayferry", read: { name: "Harrow Bay Ferry", bio: "Boats.", followers: 48200, source } }, never);
    expect(card).toEqual({ kind: "x", v: 1, sentAt: NOW, profile: {
      url: "https://x.com/harrowbayferry", person: { handle: "harrowbayferry", name: "Harrow Bay Ferry" }, bio: "Boats.",
      counts: { followers: 48200, source: { name: "Harrow Bay Ferry on X", url: "https://x.com/harrowbayferry", readAt: Date.UTC(2026, 11, 25, 19) } },
    } });
  });

  it("refuses when X gives nothing and the bot read nothing, saying how to go on", async () => {
    expect(await refusal({ post: POST })).toBe(`X gave nothing for this post without a sign-in. Open ${POST} in your browser and call again with read, or answer in text.`);
    expect(await refusal({ profile: "harrowbayferry" })).toMatch(/^X gave nothing for this account without a sign-in\. Open https:\/\/x\.com\/harrowbayferry /);
  });

  it("names what is wrong with a call", async () => {
    expect(await refusal({})).toBe("fields: give post or profile, one of them.");
    expect(await refusal({ post: POST, profile: "NASA" })).toBe("fields: give post or profile, one of them.");
    expect(await refusal({ post: "https://example.com/status/1" }, never)).toBe("post: must be a post's address on x.com.");
    expect(await refusal({ profile: "not a handle" }, never)).toBe("profile: must be a handle or a profile's address on x.com.");
    expect(await refusal({ post: "https://x.com/i/status/5", read: { name: "Ferry", text: "Boats." } }, never)).toBe("post: with read, give the address with the author's handle in it.");
    expect(await refusal({ post: POST, read: { name: "Ferry" } }, never)).toBe("read.text: is required.");
    expect(await refusal({ post: POST, read: { text: "Boats." } }, never)).toBe("read.name: is required.");
    expect(await refusal({ post: POST, read: { name: "Ferry", text: "Boats.", likes: 1.5 } }, never)).toMatch(/^read\.likes: must be a whole number/);
    expect(await refusal({ post: POST, read: { name: "Ferry", text: "Boats.", posted_at: "yesterday" } }, never)).toMatch(/^read\.posted_at: must be a full date and time/);
    expect(await refusal({ post: POST, read: { name: "Ferry", text: "Boats.", photos: [{ url: "http://pbs.twimg.com/a.jpg" }] } }, never)).toBe("read.photos[0].url: must be an https address.");
    expect(await refusal({ post: POST, read: { name: "Ferry", text: "Boats.", photos: Array.from({ length: 5 }, () => ({ url: "https://pbs.twimg.com/a.jpg" })) } }, never)).toMatch(/^read\.photos: at most 4/);
  });
});
