// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vite-plus/test";
import { loadLocale } from "@/lib/i18n";
import { ChatLanguageContext } from "./chat-language";
import { ChatMarkdown } from "./ChatMarkdown";

afterEach(() => loadLocale("en"));

it("names the copy button of a message already on screen in the language the person switches to", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const draw = (language: string) => flushSync(() => root.render(
    createElement(ChatLanguageContext, { value: language }, createElement(ChatMarkdown, { text: "```\nhello\n```" })),
  ));
  const copyName = () => host.querySelector("button")!.getAttribute("aria-label");
  draw(await loadLocale("en"));
  const english = copyName();
  draw(await loadLocale("de"));
  expect(copyName()).toBeTruthy();
  expect(copyName()).not.toBe(english);
  root.unmount();
  host.remove();
});
