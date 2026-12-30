// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { AttachedFileChip } from "./AttachedFileChip";
import { AttachmentGallery } from "./AttachmentGallery";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

async function press(name: string, label: string, answer: () => Response) {
  vi.stubGlobal("fetch", vi.fn(async () => answer()));
  await act(async () => root.render(createElement(AttachmentGallery, { files: [{ path: `/store/${name}`, name, private: true }], message: { threadId: "t", messageId: "m" } })));
  await act(async () => button(label)!.click());
  await vi.waitFor(() => expect(host.querySelector("[role=alert]")).not.toBeNull());
  return host.querySelector("[role=alert]")!.textContent;
}

it.each([["film.mp4", "Preview film.mp4"], ["memo.mp3", "Play memo.mp3"]])("offers neither another try nor a copy of %s once the file is gone", async (name, label) => {
  expect(await press(name, label, () => Response.json({ error: "gone" }, { status: 404 }))).toBe("This file isn't there any more. Ask the bot to send it again.");
  expect(host.querySelector("button")).toBeNull();
  expect(host.textContent).toContain(name);
});

it.each([["film.mp4", "Preview film.mp4"], ["memo.mp3", "Play memo.mp3"]])("offers the copy it speaks of when %s cannot be played", async (name, label) => {
  expect(await press(name, label, () => new Response("bytes", { headers: { "content-type": "text/html" } }))).toContain("You can still save a copy.");
  expect(button(label)).not.toBeNull();
  expect(button(`Save a copy of ${name}`)).not.toBeNull();
});

it("shows under its card what is in a folder a bot sent", async () => {
  const listing = { name: "photos", entries: [{ name: "harbour.jpg", bytes: 2048, mime: "image/jpeg" }], truncated: false };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(listing, { headers: { "x-tako-folder": "1" } })));
  await act(async () => root.render(createElement(AttachedFileChip, { file: { path: "/work/photos", name: "photos", private: true }, message: { threadId: "t", messageId: "m" }, card: true })));
  await act(async () => button("Save a copy of photos")!.click());
  await vi.waitFor(() => expect(button("Save a copy of harbour.jpg")).not.toBeNull());
  expect(document.body.textContent).toContain("Folder");
});
