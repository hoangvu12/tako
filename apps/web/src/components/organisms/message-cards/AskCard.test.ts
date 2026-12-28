import { createElement, type KeyboardEvent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { AskCard, AskChoices, AskDetail, AskReply, AskSettledLine, CardSettledRow, moveChoiceFocus, settledAnswer } from "./AskCard";

afterEach(() => vi.unstubAllGlobals());

const LONG = "Yes, the welcome text too, and the footer text of the pricing page, on branch fix/pricing-page-footer";

describe("AskCard", () => {
  it("is a named group with its question and explanation", () => {
    const html = renderToStaticMarkup(createElement(AskCard, { ariaLabel: "plan", title: "Choose a plan", explanation: "Why it asks." }));
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="plan"');
    expect(html).toContain("Choose a plan");
    expect(html).toContain("Why it asks.");
  });

  it("offers a dismiss button only with a name for it", () => {
    const base = { ariaLabel: "key", title: "API key" };
    expect(renderToStaticMarkup(createElement(AskCard, { ...base, onDismiss: () => {} }))).not.toContain("<button");
    expect(renderToStaticMarkup(createElement(AskCard, { ...base, onDismiss: () => {}, dismissLabel: "not now" }))).toContain('aria-label="not now"');
  });
});

describe("AskChoices", () => {
  const render = (props: Partial<Parameters<typeof AskChoices>[0]> = {}) => renderToStaticMarkup(createElement(AskChoices, {
    choices: [{ label: "Yes, only the footer text" }, { label: LONG }, { label: "No" }], label: "Should I?", onPick: () => {}, ...props,
  }));

  it("is one button per choice in a radio group", () => {
    const html = render();
    expect(html.match(/<button[^>]*data-ask-choice[^>]*>/g)).toHaveLength(3);

    expect(html).toContain('role="radiogroup"');
  });

  it("shows the tapped choice on its way and holds the others until it lands", () => {
    const html = render({ sending: "No" });
    const tags = html.match(/<button[^>]*data-ask-choice[^>]*>/g)!;
    expect(tags.map((tag) => tag.includes('aria-busy="true"'))).toEqual([false, false, true]);
    expect(tags[2]).toContain('aria-checked="true"');
    expect(tags[2]).not.toContain(' disabled=""');
    expect(tags[0]).toContain(' disabled=""');
  });

  it("is a checkbox group for several picks, and tags each choice for the surface that shows it", () => {
    const html = render({ multi: true, picked: ["No"], tag: "data-inbox-choice" });
    expect(html).toContain('role="group"');
    expect(html).toContain('role="checkbox"');
    expect(html).toContain('data-inbox-choice="No"');
  });
});

describe("grok's card anatomy", () => {
  it("puts the source and the dismiss before the title", () => {
    const html = renderToStaticMarkup(createElement(AskCard, { ariaLabel: "key", title: "API key", explanation: "Why.", source: { icon: "K", label: "Secrets" }, onDismiss: () => {}, dismissLabel: "not now" }));
    expect(html.indexOf("Secrets")).toBeLessThan(html.indexOf("API key"));
    expect(html.indexOf('aria-label="not now"')).toBeLessThan(html.indexOf("API key"));
  });

  it("folds a settled card to one 52px row in the same frame, rounded 18, which opens to its detail", () => {
    const html = renderToStaticMarkup(createElement(CardSettledRow, { icon: "K", label: "Secrets", summary: "saved · Stripe key", title: "Stripe key", detail: "saved securely." }));
    expect(html).toContain('data-ask-card="settled"');
    expect(html).toContain("rounded-[18px]");
    expect(html).toContain("ring-transparent");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/text-ink-tertiary">saved · Stripe key</);
    expect(html).not.toContain("saved securely.");
  });
});

describe("AskReply", () => {
  it("is a field with an ink send button, which waits for words", () => {
    const html = renderToStaticMarkup(createElement(AskReply, { label: "Answer", placeholder: "write your answer", color: "teal", value: "", onChange: () => {}, onSend: () => {} }));
    expect(html).toContain('placeholder="write your answer"');
    const send = /<button[^>]*type="submit"[^>]*>/.exec(html)![0];
    expect(send).toContain('aria-label="Send"');
    expect(send).toContain('disabled=""');
    expect(send).toContain('data-button-look="primary"');
  });
});

describe("AskDetail", () => {
  it("folds a long command after three lines, and keeps a short one whole", () => {
    expect(renderToStaticMarkup(createElement(AskDetail, { text: "git push", mono: true }))).not.toContain("line-clamp-3");
    const long = renderToStaticMarkup(createElement(AskDetail, { text: "git push origin fix/pricing-page-footer ".repeat(6), mono: true }));
    expect(long).toContain("line-clamp-3");
    expect(long).toContain("font-mono");
    expect(long).toContain('aria-expanded="false"');
  });
});

describe("AskSettledLine", () => {
  it("settles into one calm line that announces itself, with its own mark for an answer, a stop and an expiry", () => {
    const html = renderToStaticMarkup(createElement(AskSettledLine, { ariaLabel: "plan", children: settledAnswer("Yes, only the footer text", ["Yes, only the footer text", "No"]) }));
    expect(html).toContain('data-ask-card="settled"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("You chose:");
    expect(html).toContain("Yes, only the footer text");
    expect(html).toContain("text-success");
    expect(renderToStaticMarkup(createElement(AskSettledLine, { children: settledAnswer("Not until tomorrow", ["Yes", "No"]) }))).toContain("You answered:");
    expect(renderToStaticMarkup(createElement(AskSettledLine, { tone: "stopped", children: "stopped" }))).toContain('data-tone="stopped"');
    expect(renderToStaticMarkup(createElement(AskSettledLine, { tone: "expired", children: "expired" }))).toContain('data-tone="expired"');
  });
});

describe("moveChoiceFocus", () => {
  function setup(direction: "ltr" | "rtl", focused: number) {
    const items = [0, 1, 2].map(() => ({ focus: vi.fn() }));
    vi.stubGlobal("document", { activeElement: items[focused] });
    vi.stubGlobal("getComputedStyle", () => ({ direction }));
    const group = { querySelectorAll: () => items };
    const press = (key: string) => {
      const event = { key, currentTarget: group, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLElement>;
      moveChoiceFocus(event);
      return event;
    };
    return { items, press };
  }

  it("moves forward and wraps with the arrows", () => {
    const { items, press } = setup("ltr", 2);
    press("ArrowRight");
    expect(items[0]!.focus).toHaveBeenCalled();
  });

  it("follows the reading direction in a right-to-left chat", () => {
    const { items, press } = setup("rtl", 0);
    press("ArrowLeft");
    expect(items[1]!.focus).toHaveBeenCalled();
  });

  it("jumps to the ends with Home and End", () => {
    const { items, press } = setup("ltr", 1);
    press("End");
    expect(items[2]!.focus).toHaveBeenCalled();
    press("Home");
    expect(items[0]!.focus).toHaveBeenCalled();
  });

  it("leaves every other key alone", () => {
    const { items, press } = setup("ltr", 1);
    const event = press("Enter");
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(items.every((item) => item.focus.mock.calls.length === 0)).toBe(true);
  });
});
