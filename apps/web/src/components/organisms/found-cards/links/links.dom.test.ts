// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { LinksCard } from "../../../../../../../packages/shared/cards/links";
import { ChatCardView } from "@/components/organisms/found-cards";
import { Card } from ".";
import { LinkList } from "./LinkList";
import { size } from "./size";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const address = (index: number) => `https://site${index}.example/page-${index}`;
const read = (count: number, more: (index: number) => object = () => ({})): LinksCard => ({
  kind: "links", v: 1, sentAt: 1,
  links: Array.from({ length: count }, (_, index) => ({ id: String(index), url: address(index), page: { title: `Page ${index}` }, ...more(index) })),
});
const unread = (count: number): LinksCard => ({ kind: "links", v: 1, sentAt: 1, links: Array.from({ length: count }, (_, index) => ({ id: String(index), url: address(index) })) });

let root: Root;
let opened: string[];
let preview: (url: string) => Response | Promise<Response>;

const link = (words: string) => [...document.querySelectorAll("a")].find((one) => one.textContent!.includes(words))!;

function Shown({ card }: { card: LinksCard }) {
  const [unfolded, setUnfolded] = useState(false);
  return createElement(Card, { card, layout: size(card, 712), unfolded, unfold: () => setUnfolded(true), openItem: () => false });
}
const show = (card: LinksCard) => act(async () => root.render(createElement(Shown, { card })));

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  opened = [];
  preview = () => new Response("{}", { status: 500 });
  vi.stubGlobal("open", (url: string) => { opened.push(url); return null; });
  vi.stubGlobal("fetch", async (path: string) => preview(new URL(path, "https://app.example").searchParams.get("url")!));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

it.each([[1, 0], [3, 2], [7, 3]])("opens the page of the link a person clicks, among %i", async (count, index) => {
  await show(read(count));
  act(() => link(`Page ${index}`).click());
  expect(opened).toEqual([address(index)]);
});

it("shows every link when the searched words stand in a folded one, and leaves the keyboard where it was", async () => {
  const links = read(7).links.map(({ id, url }) => ({ id, url, written: { title: `Shop ${id}` } }));
  const search = (searchedWords?: string) => act(async () => root.render(createElement(LinkList, { links, sentAt: 1, searchedWords })));
  await search("shop 2");
  await vi.waitFor(() => expect(document.body.textContent).toContain("Shop 3"));
  expect(document.body.textContent).not.toContain("Shop 5");
  await search("SHOP 5");
  expect(document.body.textContent).toContain("Shop 5");
  expect(document.activeElement).toBe(document.body);
  await search();
  expect(document.body.textContent).toContain("Shop 5");
});

it("shows the first four of seven, and the rest in place once asked", async () => {
  await show(read(7));
  expect(document.body.textContent).toContain("Page 3");
  expect(document.body.textContent).not.toContain("Page 4");
  act(() => [...document.querySelectorAll("button")].find((one) => one.textContent!.includes("3 more links"))!.click());
  expect(document.body.textContent).toContain("Page 6");
  expect(document.body.textContent).not.toContain("more links");
  expect(document.activeElement).toBe(link("Page 4"));
});

it("says one more link when a single one is left", async () => {
  await show(read(5));
  expect([...document.querySelectorAll("button")].some((one) => one.textContent!.endsWith("1 more link"))).toBe(true);
});

it("shows four links whole, with nothing more to ask for", async () => {
  await show(read(4));
  expect(document.body.textContent).toContain("Page 3");
  expect(document.body.textContent).not.toContain("more links");
  expect(size(read(4), 712)).toMatchObject({ width: 520, height: 280 });
});

it("lays the cards out again when the answer they stand in changes", async () => {
  const showWhole = (card: LinksCard) => act(async () => root.render(createElement(ChatCardView, { card, openItem: () => false })));
  await showWhole(read(3));
  await vi.waitFor(() => expect(document.body.textContent).toContain("Page 2"));
  await showWhole(read(7));
  expect([...document.querySelectorAll("button")].some((one) => one.textContent!.includes("3 more links"))).toBe(true);
});

it("takes the whole room on a phone", () => {
  expect(size(read(1), 288).width).toBe(288);
  expect(size(read(3), 288).width).toBe(288);
  expect(size(read(7), 288).width).toBe(288);
});

it("shows a link's note and price", async () => {
  await show(read(3, (index) => ({ note: `Note ${index}`, price: { amount: 84 + index, currency: "USD", source: { name: "site", url: address(index), readAt: 1 } } })));
  expect(link("Page 1").textContent).toContain("Note 1");
  expect(link("Page 1").textContent).toContain("$85.00");
});

it.each([1, 3, 4, 7])("shows what the bot wrote in its list of %i, also once the page has been read", async (count) => {
  preview = (url) => Response.json({ preview: { url, title: "The page's own title", description: null, siteName: null, image: null, video: false } });
  const card = unread(count);
  await show({ ...card, links: card.links.map((one, index) => ({ ...one, note: `Note ${index}`, written: { title: `Desk ${index}`, price: `$${index},000/yr` } })) });
  for (const words of ["Desk 0", "$0,000/yr", "Note 0"]) expect(link("Desk 0").textContent).toContain(words);
  expect(document.body.textContent).not.toContain("own title");
});

it.each([1, 3, 4, 7])("shows a page nobody has read by its site and address, then by its title once read, among %i", async (count) => {
  let answer!: (response: Response) => void;
  preview = (url) => url === address(0) ? new Promise((resolve) => { answer = resolve; }) : new Response("{}", { status: 500 });
  await show(unread(count));
  expect(link("site0.example").textContent).toContain(count > 1 && count <= 3 ? "site0.example" : address(0));
  await act(async () => answer(Response.json({ preview: { url: address(0), title: "Read at last", description: null, siteName: null, image: null, video: false } })));
  expect(link("Read at last").textContent).toContain("site0.example");
  expect(document.body.textContent).toContain("site1.example".slice(0, count > 1 ? 13 : 0));
});

it("keeps a page that cannot be read as its site and address, and still opens it", async () => {
  await show(unread(1));
  expect(link("site0.example").textContent).toContain(address(0));
  act(() => link("site0.example").click());
  expect(opened).toEqual([address(0)]);
});

it("takes one size for its links, whether or not their pages have been read", () => {
  for (const room of [238, 308, 712]) {
    for (const count of [1, 2, 5, 6, 9]) expect(size(unread(count), room), `${count} in ${room}`).toEqual(size(read(count), room));
  }
  expect(size(read(1), 712)).toMatchObject({ width: 354, height: 72 });
  expect(size(read(3), 712)).toMatchObject({ width: 630, height: 187 });
  expect(size(read(7), 712)).toMatchObject({ width: 520, height: 326 });
});
