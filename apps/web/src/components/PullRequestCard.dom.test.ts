// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { parseGithubUrl } from "@/lib/github-refs";
import { setLocale } from "@/lib/i18n";
import type { MessageAttachmentContext } from "./AttachmentPreview";
import { PullRequestMessage } from "./PullRequestCard";

const PULL = { state: "open", title: "Show low tide times", description: "", author: { login: "mara-k" }, head: "feat/low-tide", base: "main", additions: 212, deletions: 18 };
const MINUTES = 60_000;

let root: Root;
let github: "answers" | "refuses" | "is out of reach";
let asked: number;
let inFront: boolean;
let number = 100;

const show = () => act(async () => root.render(createElement(PullRequestMessage, {
  address: parseGithubUrl(`https://github.com/birch/tide-times/pull/${number}`)!, message: { threadId: "t", messageId: "m" } as MessageAttachmentContext, children: "the link",
})));
const seen = () => document.body.textContent!.includes(PULL.title) ? "card" : document.body.textContent === "the link" ? "link" : "nothing yet";
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const happens = (event: "focus" | "online") => act(async () => { window.dispatchEvent(new Event(event)); await vi.advanceTimersByTimeAsync(0); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  setLocale("en");
  number += 1;
  github = "answers";
  asked = 0;
  inFront = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => inFront);
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly report: (changes: Array<{ isIntersecting: boolean }>) => void) {}
    observe() { this.report([{ isIntersecting: true }]); }
    disconnect() {}
  });
  vi.stubGlobal("fetch", async () => {
    asked += 1;
    return github === "is out of reach" ? Response.json({ error: "GitHub did not answer in time" }, { status: 504 }) : Response.json({ pullRequest: github === "answers" ? PULL : null });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a pull request's card in an open window", () => {
  it("stays while GitHub is out of reach, and is the link again once GitHub refuses", async () => {
    await show();
    await later(0);
    expect(seen()).toBe("card");
    github = "is out of reach";
    await later(4 * MINUTES);
    expect(seen()).toBe("card");
    github = "refuses";
    await later(2 * MINUTES);
    expect(seen()).toBe("link");
  });

  it.each(["focus", "online"] as const)("is asked for again after a failed first try, on %s", async (event) => {
    github = "is out of reach";
    await show();
    await later(0);
    expect(seen()).toBe("link");
    github = "answers";
    await happens(event);
    expect(seen()).toBe("card");
  });

  it("asks nothing while another window is in front", async () => {
    inFront = false;
    await show();
    await later(4 * MINUTES);
    await happens("online");
    expect(asked).toBe(0);
    inFront = true;
    await happens("focus");
    expect(seen()).toBe("card");
  });
});
