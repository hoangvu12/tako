import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer } from "../../../scripts/control-tako.ts";
import { MIRROR_URL } from "../x-providers/fxtwitter.ts";
import { TIMELINE_URL } from "../x-providers/shown.ts";

interface Line { text?: string; cards?: unknown; tool?: { name: string; ok?: boolean; output?: string } }

const json = (answer: unknown) => ({ type: "application/json", body: JSON.stringify(answer) });
const COVE = { screen_name: "QuietCove", name: "Quiet Cove", description: "A small harbour.", followers: 1204, following: 88, protected: false, avatar_url: "https://pbs.twimg.com/profile_images/7003/cove_normal.jpg" };

it("posts an X post, an account and a post the bot read itself as cards, fills in from the mirror what X did not give, and refuses what neither gives", async () => {
  const dir = mkdtempSync(join(tmpdir(), "x-pages-"));
  const pages = join(dir, "pages.json");
  writeFileSync(pages, JSON.stringify({
    [`${TIMELINE_URL}/harrowbayferry`]: { body: readFileSync(join(import.meta.dirname, "..", "x-providers", "fixtures", "shown-timeline-ferry.html"), "utf8") },
    [`${MIRROR_URL}/harrowbayferry/status/2136000000000000001`]: json({ tweet: { id: "2136000000000000001", author: { screen_name: "harrowbayferry" }, views: 20400 } }),
    [`${MIRROR_URL}/quietcove`]: json({ user: COVE }),
    [`${MIRROR_URL}/lockedcove`]: json({ user: { ...COVE, screen_name: "lockedcove", protected: true } }),
    [`${MIRROR_URL}/tidewatch`]: json({ user: COVE }),
  }));
  const post = "https://x.com/harrowbayferry/status/2136000000000000001";
  const unread = "https://x.com/saltpaper/status/2136000000000000003";
  const calls = [
    { kind: "x", fields: { post } },
    { kind: "x", fields: { profile: "harrowbayferry" } },
    { kind: "x", fields: { post: unread } },
    { kind: "x", fields: { post: unread, read: { name: "Salt Paper", text: "Tide clocks back in stock.", likes: 12 } } },
    { kind: "x", fields: { profile: "quietcove" } },
    { kind: "x", fields: { profile: "lockedcove" } },
    { kind: "x", fields: { profile: "tidewatch" } },
  ];
  const fixture = await launchVerificationServer({ TAKO_TEST_RECORDED_PAGES: pages, FAKE_CLAUDE_MCP_TOOLS: JSON.stringify(calls.map((args) => ({ tool: "show_cards", arguments: args }))) });
  const api = async (method: string, path: string, body?: unknown) =>
    (await fetch(fixture.info.url + path, { method, headers: { origin: fixture.info.url, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json() as Promise<any>;
  try {
    const { bot } = await api("POST", "/api/bots", { name: "Scout" });
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "What did the ferry post?" });
    const lines = async (): Promise<Line[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    const answered = async () => (await lines()).flatMap(({ tool }) => tool?.name.endsWith("show_cards") && tool.ok !== undefined ? [tool] : []);
    await expect.poll(async () => (await answered()).length, { timeout: 40_000 }).toBe(7);
    const [shownPost, shownProfile, refused, shownRead, mirrored, locked, someoneElse] = await answered();
    expect([shownPost, shownProfile, shownRead, mirrored]).toMatchObject([{ ok: true }, { ok: true }, { ok: true }, { ok: true }]);
    for (const [handle, one] of [["lockedcove", locked], ["tidewatch", someoneElse]] as const) {
      expect(one).toMatchObject({ ok: false, output: expect.stringContaining(`X gave nothing for this account without a sign-in. Open https://x.com/${handle} in your browser`) });
    }
    expect(refused).toMatchObject({ ok: false, output: expect.stringContaining(`X gave nothing for this post without a sign-in. Open ${unread} in your browser and call again with read, or answer in text. x takes fields {post} or {profile}`) });
    expect((await lines()).filter((line) => line.cards)).toMatchObject([
      { text: expect.stringContaining("Harrow Bay Ferry (@harrowbayferry) on X:\nEvening boats are back"), cards: { kind: "x", post: { url: post, author: { face: "https://pbs.twimg.com/profile_images/7001/ferry_200x200.jpg" }, photos: [{ alt: "A ferry at sunset" }, {}, {}, {}], quoted: { author: { handle: "slowrail" } }, counts: { likes: 512, source: { name: "X" }, views: 20400, viewsSource: { name: "FxTwitter" } } } } },
      { text: expect.stringContaining("48,200 followers"), cards: { kind: "x", profile: { url: "https://x.com/harrowbayferry", banner: "https://pbs.twimg.com/profile_banners/7001/1700000000", counts: { followers: 48200 } } } },
      { text: `Salt Paper (@saltpaper) on X:\nTide clocks back in stock.\n12 likes\n${unread}`, cards: { kind: "x", post: { url: unread, author: { handle: "saltpaper", name: "Salt Paper" }, counts: { likes: 12, source: { name: "x.com", url: unread } } } } },
      { text: "Quiet Cove (@QuietCove) on X, 1,204 followers\nA small harbour.\nhttps://x.com/QuietCove", cards: { kind: "x", profile: { person: { handle: "QuietCove", face: "https://pbs.twimg.com/profile_images/7003/cove_200x200.jpg" }, counts: { followers: 1204, following: 88, source: { name: "FxTwitter", url: "https://fxtwitter.com/QuietCove" } } } } },
    ]);
  } finally {
    await fixture.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 90_000);
