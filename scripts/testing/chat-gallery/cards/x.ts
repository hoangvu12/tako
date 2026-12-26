import type { XCard, XPerson, XPhoto, XPost, XProfile } from "../../../../packages/shared/cards/x";

const readAt = Date.UTC(2026, 11, 25, 19, 40);
const HOUR = 3_600_000;
const loadedAt = Date.now();

function scene(sky: string, hill: string): string {
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="${sky}"/><circle cx="390" cy="120" r="62" fill="#fff" opacity=".6"/><path d="M0 390 180 220 320 350 470 190 800 430V500H0Z" fill="${hill}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(drawing)}`;
}

const SUNSET = { url: scene("#8fd98a", "#733c6e"), alt: "A ferry at sunset" };
const DAWN = { url: scene("#8f8fe0", "#66713c") };
const NOON = { url: scene("#86c5dc", "#74523a") };
const NIGHT = { url: scene("#e0a98a", "#3c4c73") };

const FERRY: XPerson = { handle: "harrowbayferry", name: "Harrow Bay Ferry", face: scene("#6fc6c8", "#7c3355"), verified: "business" };
const RAIL: XPerson = { handle: "slowrail", name: "Slow Rail", face: scene("#d9c27e", "#3b6470") };
const NASA: XPerson = { handle: "NASA", name: "NASA", face: "https://pbs.twimg.com/profile_images/1321163587679784960/0ZxKlEKB_200x200.jpg", verified: "government" };

const ferryUrl = "https://x.com/harrowbayferry/status/2136000000000000001";
const ferryCounts = { replies: 18, reposts: 42, likes: 512, views: 20_400, source: { name: "X", url: ferryUrl, readAt } };

const ferryPost = (more: Partial<XPost> = {}): XCard => ({
  kind: "x", v: 1, sentAt: readAt,
  post: { url: ferryUrl, author: FERRY, text: "Evening boats are back from Friday. Last crossing 22:40, and yes, the café stays open.", postedAt: loadedAt - 3 * HOUR, counts: ferryCounts, ...more },
});

const photos = (...shown: XPhoto[]) => ({ photos: shown });
const profile = (shown: XProfile): XCard => ({ kind: "x", v: 1, sentAt: readAt, profile: shown });

const marsUrl = "https://x.com/NASA/status/1383221042504638464";
const mars: XCard = {
  kind: "x", v: 1, sentAt: readAt,
  post: {
    url: marsUrl, author: NASA, postedAt: Date.UTC(2021, 3, 17, 0, 49, 30),
    text: "Encouraging news: #MarsHelicopter completed a full-speed spin test—an important milestone on our path to 1st flight. The team is reviewing all data before making a decision about a potential flight attempt in the coming week. We'll keep you posted: http://go.nasa.gov/3v0mzay",
    photos: [{ url: "https://pbs.twimg.com/media/EzIwNPpVoAkRZAQ.jpg?name=medium", alt: "NASA's Mars Perseverance rover acquired this image of the Ingenuity Mars Helicopter using its Left Mastcam-Z camera, on Apr. 16, 2021 (Sol 55)." }],
    counts: { replies: 167, reposts: 1300, likes: 10_536, source: { name: "X", url: marsUrl, readAt } },
  },
};

export const x: XCard[] = [
  mars,
  ferryPost(),
  ferryPost(photos(SUNSET)),
  ferryPost(photos(SUNSET, DAWN)),
  ferryPost(photos(SUNSET, DAWN, NOON)),
  ferryPost(photos(SUNSET, DAWN, NOON, NIGHT)),
  ferryPost({ text: "Worth a read before the weekend.", quoted: { url: "https://x.com/slowrail/status/2135000000000000001", author: RAIL, text: "The night boat and the night train now meet on the same quay.", postedAt: loadedAt - 26 * HOUR } }),
  ferryPost({ linkBox: { url: "https://harrowbay.example/timetable", site: "harrowbay.example", title: "Evening timetable, from Friday", picture: NIGHT.url } }),
  ferryPost(photos({ url: "https://pbs.twimg.com/media/no-such-photo.jpg", alt: "A ferry at sunset" })),
  {
    kind: "x", v: 1, sentAt: readAt,
    post: {
      url: "https://x.com/saltpaper/status/2136000000000000003", author: { handle: "saltpaper", name: "Salt Paper" }, postedOn: "2026-12-24",
        text: "Tide clocks back in stock.\n\nPrinted by @harrowbayferry's old timetable press, two colours, 40 copies: https://saltpaper.example/shop/tide-clock-letterpress-second-run/",
      quoted: { url: "https://x.com/slowrail/status/2135000000000000002", author: RAIL, text: "", photos: [DAWN, NOON] },
    },
  },
  profile({
    url: "https://x.com/harrowbayferry", person: FERRY, banner: NIGHT.url, bio: "Boats, tides and timetables.", place: "Harrow Bay", joinedAt: Date.UTC(2016, 4, 12),
    counts: { following: 112, followers: 48_200, source: { name: "X", url: "https://x.com/harrowbayferry", readAt } },
  }),
  profile({
    url: "https://x.com/saltpaper", person: { handle: "saltpaper", name: "Salt Paper" }, bio: "Tide clocks, maps, small print runs.",
    counts: { following: 41, followers: 367, source: { name: "x.com", url: "https://x.com/saltpaper", readAt } },
  }),
  profile({
    url: "https://x.com/NASA", person: NASA, banner: "https://pbs.twimg.com/profile_banners/11348282/1796679836", bio: "Making the seemingly impossible, possible. ✨", joinedAt: Date.UTC(2007, 11, 19),
    counts: { following: 115, followers: 92_017_857, source: { name: "X", url: "https://x.com/NASA", readAt } },
  }),
];
