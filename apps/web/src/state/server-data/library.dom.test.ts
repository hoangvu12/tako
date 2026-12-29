// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { SentThing, SentThings } from "../../../../../packages/shared/sent-things";
import { forgetAnswers } from "./kept-answers";
import { useLibrary, WHOLE_LIBRARY } from "./library";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLElement, saved: () => void;
const photo: SentThing = { kind: "picture", id: "p1", name: "Balcony.jpg", path: "/a/1.jpg", at: 1, by: "person", place: { threadId: "t1", messageId: "m1", part: 0 } };

function Shelf() {
  const { shown, pin } = useLibrary("b1", WHOLE_LIBRARY);
  if (!shown) return null;
  const names = (things: SentThing[]) => things.map((thing) => (thing.kind === "picture" ? thing.name : "")).join();
  return createElement("button", { onClick: () => pin([...shown.pinned, ...shown.things][0]!) }, `pinned: ${names(shown.pinned)}; others: ${names(shown.things)}`);
}

beforeEach(async () => {
  forgetAnswers();
  let isPinned = false;
  vi.stubGlobal("fetch", async (_path: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      await new Promise<void>((resolve) => { saved = resolve; });
      isPinned = true;
      return Response.json({ ok: true });
    }
    const pinned: SentThing[] = isPinned ? [{ ...photo, pinned: true }] : [];
    return Response.json({ pinned, things: isPinned ? [] : [photo], hasMore: false, isEmpty: false } satisfies SentThings);
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(Shelf)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("moves a thing up to the pinned ones at once, and leaves it there when the server has kept it", async () => {
  await vi.waitFor(() => expect(host.textContent).toBe("pinned: ; others: Balcony.jpg"));
  await act(async () => host.querySelector("button")!.click());
  expect(host.textContent).toBe("pinned: Balcony.jpg; others: ");
  await act(async () => saved());
  await vi.waitFor(() => expect(host.textContent).toBe("pinned: Balcony.jpg; others: "));
});
