// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { ownLinkIn } from "../../../../../../../packages/shared/lone-link";
import { OwnLinkCard } from "./OwnLink";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const DESK = "https://shop.example/desk";

afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });

it.each([
  [DESK, DESK, ""],
  [`Is this any good? ${DESK}`, DESK, "Is this any good?"],
  [`Is this\nany good?\n${DESK}\n`, DESK, "Is this\nany good?"],
  [`${DESK} is this any good?`, DESK, `${DESK} is this any good?`],
  [`Is ${DESK}?`, DESK, `Is ${DESK}?`],
  ["notion.so", "https://notion.so", ""],
  ["I like notion.so", "https://notion.so", "I like notion.so"],
  ["www.shop.example.com", "https://www.shop.example.com", ""],
])("gives %j one card, and leaves an address at the end to the card", (text, url, wordsBeside) => {
  expect(ownLinkIn(text)).toEqual({ url, wordsBeside });
});

it.each([
  "no link here", `${DESK} or https://lamps.example/reading`, `${DESK} ${DESK}`,
  "https://shop.example/reset-password", "https://login.shop.example/", "https://shop.example/join?token=abc",
])("gives %j no card", (text) => {
  expect(ownLinkIn(text)).toBeNull();
});

it.each([["The desk", "shop.example"], [null, DESK]])("shows the page's title %j, else its address, and opens it", async (title, below) => {
  const opened: string[] = [];
  setLocale("en");
  forgetAnswers();
  vi.stubGlobal("open", (url: string) => { opened.push(url); return null; });
  vi.stubGlobal("fetch", async () => Response.json({ preview: { url: DESK, title, description: null, siteName: null, image: null, video: false } }));
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(OwnLinkCard, { url: DESK })));
  expect(document.body.textContent).toBe(`${title ?? "shop.example"}${below}`);
  act(() => document.querySelector("a")!.click());
  expect(opened).toEqual([DESK]);
  act(() => root.unmount());
});
