// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { forgetAnswers } from "./kept-answers";
import { useLocalBrowser } from "./local-browser";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, page: HTMLElement, isOpen: boolean, isDown: boolean, asked: string[];
const Page = ({ threadId }: { threadId: string }) => {
  const { open, known } = useLocalBrowser("nova", threadId, true);
  return !known ? "not known yet" : open ? "open" : "closed";
};
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const open = (threadId = "t1") => act(() => root.render(createElement(Page, { threadId })));
const close = () => act(() => root.render(null));

beforeEach(() => {
  vi.useFakeTimers();
  forgetAnswers();
  isOpen = true; isDown = false; asked = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return isDown ? new Response("{}", { status: 503 }) : Response.json({ open: isOpen, closed: null });
  });
  page = document.createElement("div");
  root = createRoot(page);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("opened again, says at once what it said last time, and asks only once that is five seconds old", async () => {
  open();
  expect(page.textContent).toBe("not known yet");
  await pass(100);
  close();
  open();
  expect(page.textContent).toBe("open");
  await pass(1_000);
  expect(asked).toHaveLength(1);
  close();
  await pass(5_000);
  isOpen = false;
  open();
  expect(page.textContent).toBe("open");
  await pass(100);
  expect(page.textContent).toBe("closed");
  expect(asked).toHaveLength(2);
});

it("sees the bot open and close its browser while it is shown, and nothing asks while it is not", async () => {
  isOpen = false;
  open();
  await pass(100);
  expect(page.textContent).toBe("closed");
  isOpen = true;
  await pass(5_100);
  expect(page.textContent).toBe("open");
  close();
  const before = asked.length;
  await pass(60_000);
  expect(asked).toHaveLength(before);
});

it("never shows one conversation what another one's browser did", async () => {
  open("t1");
  await pass(100);
  isOpen = false;
  open("t2");
  expect(page.textContent).toBe("not known yet");
  await pass(100);
  expect(page.textContent).toBe("closed");
});

it("asks once more before it counts a browser that gives no answer as closed, and keeps trying", async () => {
  isDown = true;
  open();
  await pass(500);
  expect(page.textContent).toBe("not known yet");
  await pass(1_000);
  expect(page.textContent).toBe("closed");
  isDown = false;
  await pass(5_500);
  expect(page.textContent).toBe("open");
});

it("keeps what it showed when a later answer does not come", async () => {
  open();
  await pass(100);
  isDown = true;
  await pass(12_000);
  expect(page.textContent).toBe("open");
});
