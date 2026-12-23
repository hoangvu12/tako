import { describe, expect, it } from "vite-plus/test";
import { RELEASES_PAGE, apkBehind, parseChangelog, parseGitHubReleases, parseLatestFeed, releasesBetween, releasesFor } from "./release-notes";

const body = {
  v: 1,
  releases: [
    { version: "0.2.30", date: "2026-11-21", items: [{ text: "Docker servers update themselves", area: "server" }] },
    { version: "0.2.32", date: "2026-11-27", title: "Updates everywhere", items: [{ text: "Check for updates on the phone", area: "phone", issue: 353 }, { text: "  Enter queues\n a message ", area: "desktop" }] },
    { version: "0.2.31", items: [{ text: "Zip attachments", area: "all" }, { text: "", area: "all" }, { text: "Odd area", area: "watch" }] },
    { version: "latest", items: [{ text: "not a version", area: "all" }] },
    { version: "0.2.29", items: [] },
  ],
};

describe("changelog.json", () => {
  it("reads nothing from a missing or odd file", () => {
    for (const odd of [null, undefined, "", 404, {}, { releases: "no" }, { releases: [null, 3, "x"] }]) expect(parseChangelog(odd)).toEqual([]);
  });

  it("keeps real releases newest first, with tidy lines, and drops what is not one", () => {
    const releases = parseChangelog(body);
    expect(releases.map((release) => release.version)).toEqual(["0.2.32", "0.2.31", "0.2.30"]);
    expect(releases[0]).toEqual({ version: "0.2.32", date: "2026-11-27", title: "Updates everywhere", items: [
      { text: "Check for updates on the phone", area: "phone", issue: 353 }, { text: "Enter queues a message", area: "desktop" },
    ] });
    expect(releases[1]!.items).toEqual([{ text: "Zip attachments", area: "all" }, { text: "Odd area", area: "all" }]);
  });

  it("gives each surface its own lines and the lines for everyone", () => {
    const phone = releasesFor(parseChangelog(body), ["phone", "server"]);
    expect(phone.map((release) => [release.version, release.items.map((item) => item.text)])).toEqual([
      ["0.2.32", ["Check for updates on the phone"]], ["0.2.31", ["Zip attachments", "Odd area"]], ["0.2.30", ["Docker servers update themselves"]],
    ]);
    expect(releasesFor(parseChangelog(body), ["cli"]).map((release) => release.version)).toEqual(["0.2.31"]);
  });

  it("finds what an update brought: after the old version, up to the new one", () => {
    const releases = parseChangelog(body);
    expect(releasesBetween(releases, "0.2.30", "0.2.32").map((release) => release.version)).toEqual(["0.2.32", "0.2.31"]);
    expect(releasesBetween(releases, "0.2.31", "0.2.31")).toEqual([]);
    expect(releasesBetween(releases, null, "0.2.31").map((release) => release.version)).toEqual(["0.2.31", "0.2.30"]);
  });
});

describe("GitHub release notes", () => {
  it("reads each release's bullet lines as its changes, newest first, and drops the feed and empty releases", () => {
    const releases = parseGitHubReleases([
      { tag_name: "v0.2.49-nightly.202612180204", name: "Takodachi nightly", published_at: "2026-12-18T02:20:16Z", body: "Intro.\n\n### Changes\n- Zip attachments\n* Enter queues a message\n\n<!-- fingerprint: ab -->" },
      { tag_name: "feed", body: "- The signed latest.json" },
      { tag_name: "v0.2.49-nightly.202612190342", body: "- Phone pairing by QR\r\n- Faster  start" },
      { tag_name: "v0.2.48", body: "No list here." },
    ]);
    expect(releases).toEqual([
      { version: "0.2.49-nightly.202612190342", items: [{ text: "Phone pairing by QR", area: "all" }, { text: "Faster start", area: "all" }] },
      { version: "0.2.49-nightly.202612180204", date: "2026-12-18", title: "Takodachi nightly", items: [{ text: "Zip attachments", area: "all" }, { text: "Enter queues a message", area: "all" }] },
    ]);
    expect(releasesBetween(releases, "0.2.49-nightly.202612180204", "0.2.49-nightly.202612190342").map((release) => release.version)).toEqual(["0.2.49-nightly.202612190342"]);
  });

  it("reads nothing from an answer that is not a list", () => {
    for (const odd of [null, { message: "API rate limit exceeded" }, "x"]) expect(parseGitHubReleases(odd)).toEqual([]);
  });
});

describe("latest.json for Android", () => {
  const feed = (android: unknown) => parseLatestFeed({ v: 1, version: "0.2.31", signature: "r1.x", android });

  it("says nothing without an android part", () => {
    expect(parseLatestFeed({ v: 1, version: "0.2.31" })).toEqual({ version: "0.2.31", android: null });
    expect(parseLatestFeed(null)).toEqual({ version: null, android: null });
    expect(feed({ version: "soon" }).android).toBeNull();
    expect(apkBehind(parseLatestFeed(null), { version: "1.2.9" })).toBe(false);
  });

  it("links only our own downloads, and our releases page for any other", () => {
    for (const repo of ["tako", "takodachi"]) {
      const ours = `https://github.com/hoangvu12/${repo}/releases/download/v0.2.48-nightly.202612190204/DuskBot-Nightly-0.2.48-nightly.202612190204.apk`;
      expect(feed({ version: "0.2.48-nightly.202612190204", code: 507004, url: ours }).android)
        .toEqual({ version: "0.2.48-nightly.202612190204", code: 507004, url: ours });
    }
    for (const url of ["https://github.com/hoangvu12/takoyaki/releases/download/v0.2.31/DuskBot.apk", "https://github.com/DuskBotAI/duskbot-releases/releases/download/v0.2.31/DuskBot.apk", "https://dusk.bot/download", "https://evil.example/DuskBot.apk"]) {
      expect(feed({ version: "1.2.12", url }).android?.url, url).toBe(RELEASES_PAGE);
    }
  });

  it("knows a newer nightly from this one", () => {
    const newer = feed({ version: "0.2.48-nightly.202612190204", code: 507004 });
    expect(apkBehind(newer, { version: "0.2.48-nightly.202612180204" })).toBe(true);
    expect(apkBehind(newer, { version: "0.2.48-nightly.202612190204" })).toBe(false);
    expect(apkBehind(newer, { version: "0.2.49-nightly.202612010000" })).toBe(false);
  });

  it("compares the build number when both say one, else the version", () => {
    const newer = feed({ version: "1.2.12", code: 13 });
    expect(apkBehind(newer, { version: "1.2.9" })).toBe(true);
    expect(apkBehind(newer, { version: "1.2.12" })).toBe(false);
    expect(apkBehind(newer, { version: "1.2.13" })).toBe(false);
    expect(apkBehind(newer, { version: "1.2.12", build: 12 })).toBe(true);
    expect(apkBehind(newer, { version: "9.9.9", build: 13 })).toBe(false);
    expect(apkBehind(newer, { version: "dev" })).toBe(false);
  });
});
