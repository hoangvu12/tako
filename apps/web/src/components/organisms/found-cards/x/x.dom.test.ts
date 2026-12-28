// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { x, type XCard, type XPost, type XProfile } from "../../../../../../../packages/shared/cards/x";
import { ageText, Card } from ".";
import { size } from "./size";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.UTC(2026, 11, 25, 19, 40);
const HOUR = 3_600_000;
const url = "https://x.com/harrowbayferry/status/7";
const source = { name: "X", url, readAt: NOW };
const FERRY = { handle: "harrowbayferry", name: "Harrow Bay Ferry" };

let root: Root;
let opened: string[];
let copied: string[];
let notLoadedYet: string | undefined;

const post = (more: Partial<XPost> = {}): XCard => ({ kind: "x", v: 1, sentAt: NOW, post: { url, author: FERRY, text: "Evening boats are back.", ...more } });
const profile = (more: Partial<XProfile> = {}): XCard => ({ kind: "x", v: 1, sentAt: NOW, profile: { url: "https://x.com/harrowbayferry", person: FERRY, ...more } });

function show(card: XCard) {
  act(() => root.render(createElement(Card, { card, layout: size(card, 700), unfolded: false, unfold: () => {}, openItem: () => false })));
}

const named = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
const button = (words: string) => [...document.querySelectorAll<HTMLElement>("button, a")].find((one) => one.textContent!.includes(words))!;
const press = (element: HTMLElement) => act(async () => { element.click(); });

beforeEach(() => {
  setLocale("en");
  opened = [];
  copied = [];
  notLoadedYet = undefined;
  Object.defineProperty(document, "fonts", { configurable: true, value: { check: (font: string) => notLoadedYet === undefined || !font.includes(notLoadedYet) } });
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal("open", (address: string) => { opened.push(address); return null; });
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  document.body.style.fontFamily = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("opens the post on x.com from the card", async () => {
  show(post());
  await press(named("Open post by Harrow Bay Ferry on X"));
  expect(opened).toEqual([url]);
});

it("opens a link, a mentioned account, the quoted post and the link box each at its own address", async () => {
  show(post({
    text: "Times at https://harrowbay.example/times/, says @slowrail.",
    quoted: { url: "https://x.com/slowrail/status/3", author: { handle: "slowrail", name: "Slow Rail" }, text: "Same quay now." },
    linkBox: { url: "https://harrowbay.example/timetable", site: "harrowbay.example", title: "Evening timetable" },
  }));
  expect(document.body.textContent).toContain("Times at harrowbay.example/times, says @slowrail.");
  await press(button("harrowbay.example/times"));
  await press(button("@slowrail"));
  await press(button("Same quay now."));
  await press(button("Evening timetable"));
  expect(opened).toEqual(["https://harrowbay.example/times/", "https://x.com/slowrail", "https://x.com/slowrail/status/3", "https://harrowbay.example/timetable"]);
});

it("copies the post's address and says so", async () => {
  show(post());
  await press(named("Copy link"));
  expect(copied).toEqual([url]);
  expect(named("Copied to clipboard")).toBeTruthy();
  expect(opened).toEqual([]);
});

it("shows only the counts that were read, each shortened", () => {
  show(post({ counts: { replies: 167, likes: 10_536, source } }));
  expect(named("167 replies").textContent).toBe("167");
  expect(named("10.5K likes").textContent).toBe("10.5K");
  expect(document.querySelector('[aria-label$="reposts"]')).toBeNull();
  expect(document.querySelector('[aria-label$="views"]')).toBeNull();
});

it("says how long ago a post was made, and the year once it is another year's", () => {
  expect(ageText(NOW - 20_000, NOW)).toBe("Now");
  expect(ageText(NOW - 5 * 60_000, NOW)).toBe("5m");
  expect(ageText(NOW - 3 * HOUR, NOW)).toBe("3h");
  expect(ageText(NOW - 6 * 24 * HOUR, NOW)).toBe("6d");
  expect(ageText(Date.UTC(2026, 2, 14, 12), NOW)).toBe("Mar 14");
  expect(ageText(Date.UTC(2021, 3, 17, 12), NOW)).toBe("Apr 17, 2021");
  show(post({ postedAt: NOW - 3 * HOUR }));
  expect(document.body.textContent).toContain("@harrowbayferry· 3h");
});

it("shows the day alone when the time of day is not known", () => {
  show(post({ postedOn: "2026-12-24" }));
  expect(document.body.textContent).toContain("· Dec 24");
});

it("puts the photo's description where a photo failed to load", () => {
  show(post({ photos: [{ url: "https://pbs.twimg.com/media/gone.jpg", alt: "A ferry at sunset" }] }));
  act(() => { document.querySelector("img")!.dispatchEvent(new Event("error")); });
  expect(document.querySelector("img")).toBeNull();
  expect(named("Photo could not load")).toBeTruthy();
  expect(document.body.textContent).toContain("A ferry at sunset");
});

it("draws a card in the fonts that were loaded when it was measured, so a font arriving later moves no line", () => {
  document.body.style.fontFamily = '"Late Face", sans-serif';
  notLoadedYet = "Late Face";
  show(post());
  expect(getComputedStyle(document.querySelector("p")!).fontFamily).toBe("sans-serif");
});

it("says one reply, one like and one follower in the plain text", () => {
  expect(x.text(post({ counts: { replies: 1, reposts: 2, likes: 1, views: 1, source } }))).toContain("1 reply, 2 reposts, 1 like, 1 view");
  expect(x.text(profile({ counts: { followers: 1, source } }))).toContain("on X, 1 follower\n");
});

it("draws the account's first letter where it has no face", () => {
  show(profile({ person: { handle: "harrowbayferry", name: "harrow bay ferry" } }));
  expect(document.querySelector("img")).toBeNull();
  expect(document.body.textContent).toContain("H");
});

it("opens the account on x.com, and its about page from the joining date", async () => {
  show(profile({ bio: "Boats.", joinedAt: Date.UTC(2016, 4, 12), counts: { following: 112, followers: 48_200, source } }));
  expect(document.body.textContent).toContain("112 following");
  expect(document.body.textContent).toContain("48.2K followers");
  await press(button("Go to profile"));
  await press(button("Joined May 2016"));
  await press(button("Follow"));
  expect(opened).toEqual(["https://x.com/harrowbayferry", "https://x.com/harrowbayferry/about", "https://x.com/intent/follow?screen_name=harrowbayferry"]);
});
