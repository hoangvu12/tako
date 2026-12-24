import { describe, expect, it } from "vite-plus/test";

import { findPlaces, placeLinksAsWords } from "./app-places.ts";
import "./server-line-packs.ts";

const english = { language: undefined, botName: "Nova" };
const german = { language: "de", botName: "Nova" };

describe("finding a place in the app", () => {
  it("answers with a link, what to press there and where it is on the phone", () => {
    expect(findPlaces("add a login", english)).toEqual([
      "Place: [Settings › Vault](duskbot://settings/add-login), then New item › Add login. Phone app: You and settings › Vault › Add a login.",
    ]);
    expect(findPlaces("notification sound", english)).toEqual([
      "Place: [Settings › General](duskbot://settings/notification-sound), then Notification sound. Not in the phone app.",
    ]);
  });

  it("answers in the person's language, whether they or the bot wrote the words in it or in English", () => {
    const [vault] = findPlaces("add login", german);
    expect(vault).toContain("[Einstellungen › ");
    expect(vault).toContain("](duskbot://settings/add-login)");
    expect(findPlaces("Einstellungen Sprache", german).join("\n")).toContain("duskbot://settings/language");
  });

  it("names a bot's own settings by the bot", () => {
    expect(findPlaces("working folder", english)[0]).toContain("[Nova › Advanced › Working folder](duskbot://settings/bot-folder)");
  });

  it("names the fold a page's row is in", () => {
    expect(findPlaces("connect from elsewhere", english)).toEqual([
      "Place: [Settings › Computer › Advanced › Connect from elsewhere](duskbot://settings/remote). Not in the phone app.",
    ]);
  });

  it("lists every place when asked for them, and none for words no place has", () => {
    const all = findPlaces("places", english);
    expect(all).toContain("[Settings › Advanced › Backups](duskbot://settings/backups)");
    expect(all).toContain("[Connect apps](duskbot://settings/connect-apps)");
    expect(findPlaces("xylophone", english)).toEqual([]);
  });
});

describe("a message for a chat app", () => {
  it("has the path in the person's language for each link into the app, and keeps web links and words", () => {
    const text = "Open [the vault](duskbot://settings/add-login) or read [this](https://example.com/a).";
    expect(placeLinksAsWords(text, english)).toBe("Open Settings › Vault or read [this](https://example.com/a).");
    expect(placeLinksAsWords(text, german)).toMatch(/^Open Einstellungen › /);
    expect(placeLinksAsWords("In [Nova › Memory](duskbot://settings/bot-memory?bot=b2) and [old](duskbot://settings/gone).", english)).toBe("In Nova › Memory and old.");
  });
});
